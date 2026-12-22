/**
 * Persistência de bloqueios (UC-A05): o item `BLOQUEIO#<id>/META` e as
 * ocupações `OCUPACAO#<casaId>/NOITE#<data>` que ele cria, sempre na mesma
 * transação (RN7) — nunca um bloqueio sem noites nem noites sem bloqueio.
 *
 * Mora fora de `lib/db.ts` só para não inchar aquele arquivo; usa o mesmo
 * cliente, nome de tabela e builder de chave de ocupação.
 */
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { somarDias, type DataISO, type TipoOcupacao } from "@recanto/shared";

import type { Bloqueio, OcupacaoDetalhada } from "../domain/bloqueios";
import { MAX_NOITES_BLOQUEIO } from "../domain/bloqueios";
import { chaveOcupacao, documentoDb, nomeTabela } from "./db";

type ItemTransacao = NonNullable<TransactWriteCommandInput["TransactItems"]>[number];

export function chaveBloqueio(bloqueioId: string): { PK: string; SK: string } {
  return { PK: `BLOQUEIO#${bloqueioId}`, SK: "META" };
}

/** GSI1 do bloqueio: lista os de uma casa, ordenados por início, sem `Scan`. */
function indiceBloqueio(bloqueio: Pick<Bloqueio, "casaId" | "inicio" | "bloqueioId">) {
  return { GSI1PK: `BLOQUEIO#${bloqueio.casaId}`, GSI1SK: `${bloqueio.inicio}#${bloqueio.bloqueioId}` };
}

/**
 * `Query PK = OCUPACAO#<casaId>, SK BETWEEN NOITE#<de> AND NOITE#<ate>`, com
 * `tipo` e `refId` — o que `lib/db.ts#consultarOcupacoes` omite de propósito
 * para nunca vazar numa resposta pública. Só o backoffice chama esta.
 */
export async function consultarOcupacoesDetalhadas(
  casaId: string,
  de: DataISO,
  ate: DataISO,
): Promise<OcupacaoDetalhada[]> {
  const itens: OcupacaoDetalhada[] = [];
  let chaveExclusiva: Record<string, unknown> | undefined;

  do {
    const pagina = await documentoDb.send(
      new QueryCommand({
        TableName: nomeTabela(),
        KeyConditionExpression: "PK = :pk AND SK BETWEEN :de AND :ate",
        // `data` é a SK sem o prefixo; `tipo` e `refId` são palavras que o DynamoDB não reserva.
        ProjectionExpression: "SK, tipo, refId, pendente, expiraEm",
        ExpressionAttributeValues: {
          ":pk": `OCUPACAO#${casaId}`,
          ":de": `NOITE#${de}`,
          ":ate": `NOITE#${ate}`,
        },
        ExclusiveStartKey: chaveExclusiva,
      }),
    );

    for (const item of pagina.Items ?? []) {
      itens.push({
        data: String(item.SK).replace("NOITE#", ""),
        tipo: item.tipo as TipoOcupacao,
        refId: String(item.refId),
        ...(item.pendente === undefined ? {} : { pendente: item.pendente as boolean }),
        ...(item.expiraEm === undefined ? {} : { expiraEm: item.expiraEm as string }),
      });
    }
    chaveExclusiva = pagina.LastEvaluatedKey;
  } while (chaveExclusiva !== undefined);

  return itens;
}

/**
 * Cancelamento de transação por motivo que a releitura resolve: uma condição
 * que falhou (alguém ocupou a noite) ou outra transação mexendo nos mesmos
 * itens. Qualquer outro motivo (permissão, validação) é bug e sobe.
 */
function ehConflitoDeTransacao(erro: unknown): boolean {
  if (!(erro instanceof TransactionCanceledException)) return false;
  const motivos = erro.CancellationReasons ?? [];
  return (
    motivos.length > 0 &&
    motivos.every((m) => m.Code === "None" || m.Code === "ConditionalCheckFailed" || m.Code === "TransactionConflict")
  );
}

export type ResultadoEscrita = "OK" | "CONFLITO";

/**
 * Cria o bloqueio e as ocupações das noites numa transação (RN7).
 *
 * A condição de cada noite é o que garante a CORREÇÃO sob corrida (RN4/RN5):
 * só vale se a noite está livre ou se é uma pendência já vencida. A leitura
 * anterior do handler serve à MENSAGEM (nomear quem ocupa); se alguém ocupar
 * uma noite entre a leitura e a escrita, esta condição falha e devolve
 * `CONFLITO` para o handler reler.
 *
 * `expiraEm < :agora` compara strings ISO: ambas saem de `formatarInstanteIso`,
 * no mesmo formato e fuso, então a ordem lexicográfica é a cronológica.
 */
export async function criarBloqueio(bloqueio: Bloqueio, agora: string): Promise<ResultadoEscrita> {
  const noitesDoBloqueio = bloqueio.noites;
  if (noitesDoBloqueio.length === 0 || noitesDoBloqueio.length > MAX_NOITES_BLOQUEIO) {
    throw new RangeError(`um bloqueio ocupa de 1 a ${MAX_NOITES_BLOQUEIO} noites`);
  }

  const itens: ItemTransacao[] = [
    {
      Put: {
        TableName: nomeTabela(),
        Item: { ...chaveBloqueio(bloqueio.bloqueioId), ...indiceBloqueio(bloqueio), ...bloqueio },
        ConditionExpression: "attribute_not_exists(PK)",
      },
    },
    ...noitesDoBloqueio.map(
      (data): ItemTransacao => ({
        Put: {
          TableName: nomeTabela(),
          Item: {
            ...chaveOcupacao(bloqueio.casaId, data),
            casaId: bloqueio.casaId,
            data,
            tipo: "BLOQUEIO",
            refId: bloqueio.bloqueioId,
          },
          ConditionExpression: "attribute_not_exists(PK) OR (pendente = :verdadeiro AND expiraEm < :agora)",
          ExpressionAttributeValues: { ":verdadeiro": true, ":agora": agora },
        },
      }),
    ),
  ];

  try {
    await documentoDb.send(new TransactWriteCommand({ TransactItems: itens }));
    return "OK";
  } catch (erro) {
    if (ehConflitoDeTransacao(erro)) return "CONFLITO";
    throw erro;
  }
}

/** `GetItem BLOQUEIO#<id>/META`; `undefined` se não existe (ou já foi removido). */
export async function obterBloqueio(bloqueioId: string): Promise<Bloqueio | undefined> {
  const resultado = await documentoDb.send(
    new GetCommand({ TableName: nomeTabela(), Key: chaveBloqueio(bloqueioId) }),
  );
  return resultado.Item === undefined ? undefined : paraBloqueio(resultado.Item);
}

function paraBloqueio(item: Record<string, unknown>): Bloqueio {
  return {
    bloqueioId: String(item.bloqueioId),
    casaId: String(item.casaId),
    inicio: String(item.inicio),
    fim: String(item.fim),
    motivo: String(item.motivo),
    noites: (item.noites as string[]) ?? [],
    criadoEm: String(item.criadoEm),
    criadoPor: String(item.criadoPor),
  };
}

/**
 * Bloqueios de uma casa que tocam `[de, ate]` (inclusivos), pelo GSI1.
 *
 * O índice ordena por `inicio`, então só dá para cortar pelo lado de `ate`
 * (início depois dele não toca). Pelo lado de `de`, a RN3 ajuda: um bloqueio
 * tem no máximo 60 noites, logo quem termina em `de` começou no mais cedo
 * 59 dias antes — esse é o limite inferior da consulta, e `fim >= de` é
 * conferido em código para os que ficaram de fora do intervalo.
 */
export async function listarBloqueiosDaCasa(
  casaId: string,
  de: DataISO,
  ate: DataISO,
): Promise<Bloqueio[]> {
  const itens: Bloqueio[] = [];
  let chaveExclusiva: Record<string, unknown> | undefined;

  do {
    const pagina = await documentoDb.send(
      new QueryCommand({
        TableName: nomeTabela(),
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk AND GSI1SK BETWEEN :de AND :ate",
        ExpressionAttributeValues: {
          ":pk": `BLOQUEIO#${casaId}`,
          ":de": somarDias(de, -(MAX_NOITES_BLOQUEIO - 1)),
          // `~` vem depois de qualquer caractere de um ULID: inclui todo bloqueio que começa em `ate`.
          ":ate": `${ate}#~`,
        },
        ExclusiveStartKey: chaveExclusiva,
      }),
    );
    for (const item of pagina.Items ?? []) itens.push(paraBloqueio(item));
    chaveExclusiva = pagina.LastEvaluatedKey;
  } while (chaveExclusiva !== undefined);

  return itens.filter((bloqueio) => bloqueio.fim >= de);
}

/**
 * Remove o bloqueio e as noites `noitesProprias` numa transação (RN8).
 *
 * Cada noite só é apagada se ainda pertence a este bloqueio (`refId`): se
 * mudou de dono desde a leitura, a transação cancela e devolve `CONFLITO`
 * para o handler reler e filtrar de novo (E9). O próprio bloqueio exige
 * `attribute_exists(PK)`: duas remoções simultâneas não apagam duas vezes.
 */
export async function removerBloqueio(
  bloqueio: Pick<Bloqueio, "bloqueioId" | "casaId">,
  noitesProprias: readonly DataISO[],
): Promise<ResultadoEscrita> {
  const itens: ItemTransacao[] = [
    {
      Delete: {
        TableName: nomeTabela(),
        Key: chaveBloqueio(bloqueio.bloqueioId),
        ConditionExpression: "attribute_exists(PK)",
      },
    },
    ...noitesProprias.map(
      (data): ItemTransacao => ({
        Delete: {
          TableName: nomeTabela(),
          Key: chaveOcupacao(bloqueio.casaId, data),
          ConditionExpression: "tipo = :tipo AND refId = :id",
          ExpressionAttributeValues: { ":tipo": "BLOQUEIO", ":id": bloqueio.bloqueioId },
        },
      }),
    ),
  ];

  try {
    await documentoDb.send(new TransactWriteCommand({ TransactItems: itens }));
    return "OK";
  } catch (erro) {
    if (ehConflitoDeTransacao(erro)) return "CONFLITO";
    throw erro;
  }
}
