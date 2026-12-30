/**
 * Cliente DynamoDB e builders de chave — docs/03-tecnico/02-modelo-de-dados.md.
 *
 * Único lugar do backend que conhece `PK`/`SK`/`GSI1`. `domain/` nunca importa
 * este módulo (docs/03-tecnico/01-arquitetura.md) — ele só recebe os dados já
 * lidos, na forma de registros simples.
 *
 * O cliente é criado uma vez, em escopo de módulo: é o padrão recomendado para
 * Lambda (reaproveita a conexão entre invocações do mesmo container), e o motivo
 * de a Function URL não pagar o custo de abrir uma conexão nova a cada requisição.
 */

import {
  ConditionalCheckFailedException,
  DynamoDBClient,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb";
import {
  BatchGetCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type BatchGetCommandOutput,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";

import {
  LIMITE_FOTOS_POR_CASA,
  casaArmazenadaSchema,
  configPrecosSchema,
  type Casa,
  type ConfigGeral,
  type ConfigPrecos,
  type Foto,
  type StatusCasa,
} from "@recanto/shared";

import { PRIVACIDADE_PADRAO, TERMOS_PADRAO } from "../domain/textosPadrao";
import { ErroHttp } from "./erros";

const NOME_TABELA_PADRAO = "recanto-paraiso-dev";

/**
 * `DYNAMODB_ENDPOINT` só é definida em teste de integração (DynamoDB Local via
 * Docker — docs/03-tecnico/14-estrategia-de-testes.md). Em produção, o SDK resolve
 * o endpoint real a partir da região do ambiente Lambda.
 *
 * Exportado para o teste de integração criar/apagar a tabela (`test/esquema.ts`).
 */
export const clienteDynamoDB = new DynamoDBClient(
  process.env.DYNAMODB_ENDPOINT !== undefined
    ? { endpoint: process.env.DYNAMODB_ENDPOINT }
    : {},
);

export const documentoDb = DynamoDBDocumentClient.from(clienteDynamoDB, {
  marshallOptions: { removeUndefinedValues: true },
});

export function nomeTabela(env: NodeJS.ProcessEnv = process.env): string {
  return env.TABELA ?? NOME_TABELA_PADRAO;
}

export function chaveCasa(casaId: string): { PK: string; SK: string } {
  return { PK: `CASA#${casaId}`, SK: "META" };
}

export function chaveSlug(slug: string): { PK: string; SK: string } {
  return { PK: `SLUG#${slug}`, SK: "META" };
}

/** GSI1 do item `CASA#<id>/META`: lista a vitrine ordenada sem `Scan` (`ordem` com
 * zero à esquerda, para ordenar como string). */
function indiceOrdemCasas(casaId: string, ordem: number): { GSI1PK: string; GSI1SK: string } {
  return { GSI1PK: "CASAS", GSI1SK: `${String(ordem).padStart(4, "0")}#${casaId}` };
}

/**
 * Cancelamento de transação por motivo que a releitura resolve: uma condição
 * que falhou (alguém ocupou a noite) ou outra transação mexendo nos mesmos
 * itens. Qualquer outro motivo (permissão, validação) é bug e sobe.
 */
export function ehConflitoDeTransacao(erro: unknown): boolean {
  if (!(erro instanceof TransactionCanceledException)) return false;
  const motivos = erro.CancellationReasons ?? [];
  return (
    motivos.length > 0 &&
    motivos.every((m) => m.Code === "None" || m.Code === "ConditionalCheckFailed" || m.Code === "TransactionConflict")
  );
}

export function chaveOcupacao(casaId: string, data: string): { PK: string; SK: string } {
  return { PK: `OCUPACAO#${casaId}`, SK: `NOITE#${data}` };
}

/** Registro de ocupação de noite como vem do banco — ver `OcupacaoNoite` em `domain/disponibilidade.ts`. */
export interface ItemOcupacao {
  SK: string;
  pendente?: boolean;
  expiraEm?: string;
}

/**
 * `GetItem CASA#<casaId>/META`, projetando só `status` e `nome`: o que a criação de uma
 * reserva ou de uma entrada na fila precisa saber da casa (guardar o nome na reserva evita
 * uma leitura a cada tela e preserva o que o hóspede viu, mesmo se a casa for renomeada).
 */
export async function obterResumoCasa(casaId: string): Promise<{ status: string; nome: string } | undefined> {
  const resultado = await documentoDb.send(
    new GetCommand({
      TableName: nomeTabela(),
      Key: chaveCasa(casaId),
      ProjectionExpression: "#status, nome",
      ExpressionAttributeNames: { "#status": "status" },
    }),
  );
  const item = resultado.Item as { status?: string; nome?: string } | undefined;
  if (item?.status === undefined) return undefined;
  return { status: item.status, nome: item.nome ?? "" };
}

/**
 * `GetItem CASA#<casaId>/META`, projetando só `status`.
 *
 * Suficiente para as rotas que precisam apenas confirmar que a casa existe e está
 * `ATIVA` (UC-P02, UC-P03) — o restante do item (fotos, descrição, preços) é
 * assunto de `GET /api/casas/{slug}`, não construído ainda.
 */
export async function obterStatusCasa(casaId: string): Promise<string | undefined> {
  const resultado = await documentoDb.send(
    new GetCommand({
      TableName: nomeTabela(),
      Key: chaveCasa(casaId),
      ProjectionExpression: "#status",
      ExpressionAttributeNames: { "#status": "status" },
    }),
  );

  return (resultado.Item as { status?: string } | undefined)?.status;
}

/**
 * `GetItem CASA#<casaId>/META` completo (UC-A02: `GET`/`PUT /api/admin/casas/{casaId}`).
 * `undefined` se a casa não existe — `404` no handler.
 *
 * Valida a forma com `casaArmazenadaSchema` antes de devolver, mesmo princípio de
 * `obterConfigPrecos`: este item é uma árvore (camas, localização, fotos), não um
 * campo simples como o `status` que `obterStatusCasa` projeta.
 */
export async function obterCasa(casaId: string): Promise<Casa | undefined> {
  const resultado = await documentoDb.send(
    new GetCommand({ TableName: nomeTabela(), Key: chaveCasa(casaId) }),
  );
  if (resultado.Item === undefined) return undefined;

  const validado = casaArmazenadaSchema.safeParse(resultado.Item);
  if (!validado.success) {
    throw new Error(`Item da casa ${casaId} com formato inválido: ${validado.error.message}`);
  }
  return validado.data;
}

/**
 * `Query GSI1PK = CASAS` (UC-A02: `GET /api/admin/casas`), paginando até
 * esgotar — sem `Scan`. O `GSI1` já projeta `ALL`, então cada página traz a
 * casa inteira, sem um `GetItem` por item.
 *
 * O resultado já vem ordenado por `GSI1SK` (`<ordem padded>#<casaId>`), que é
 * a própria ordem de exibição — não precisa reordenar na aplicação.
 */
export async function listarCasas(): Promise<Casa[]> {
  const itens: Casa[] = [];
  let chaveExclusiva: Record<string, unknown> | undefined;

  do {
    const pagina = await documentoDb.send(
      new QueryCommand({
        TableName: nomeTabela(),
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": "CASAS" },
        ExclusiveStartKey: chaveExclusiva,
      }),
    );

    for (const item of pagina.Items ?? []) {
      const validado = casaArmazenadaSchema.safeParse(item);
      if (!validado.success) {
        throw new Error(`Item de casa na listagem com formato inválido: ${validado.error.message}`);
      }
      itens.push(validado.data);
    }
    chaveExclusiva = pagina.LastEvaluatedKey;
  } while (chaveExclusiva !== undefined);

  return itens;
}

export function chavePrecos(casaId: string): { PK: string; SK: string } {
  return { PK: `CASA#${casaId}`, SK: "PRECOS" };
}

/**
 * `GetItem CASA#<casaId>/PRECOS` (UC-P03). `undefined` se a casa não tem preços
 * configurados ainda — E4 do UC-P03, tratado pelo handler como `NAO_ENCONTRADO`.
 *
 * Valida a forma do item com `configPrecosSchema` antes de devolver: diferente de
 * `obterStatusCasa` (um único campo string), este item é uma árvore com temporadas e
 * feriados, e `calcularCotacao` não tem guarda própria contra formato inesperado —
 * um item corrompido deve virar `ERRO_INTERNO` limpo no handler, não um erro de
 * runtime vazando daquela função.
 */
export async function obterConfigPrecos(casaId: string): Promise<ConfigPrecos | undefined> {
  const resultado = await documentoDb.send(
    new GetCommand({ TableName: nomeTabela(), Key: chavePrecos(casaId) }),
  );
  if (resultado.Item === undefined) return undefined;

  const validado = configPrecosSchema.safeParse(resultado.Item);
  if (!validado.success) {
    throw new Error(`Item de preços de ${casaId} com formato inválido: ${validado.error.message}`);
  }
  return validado.data;
}

/**
 * Casas visíveis na vitrine (UC-P01, RN1): só `ATIVA`. Lê a mesma lista que o
 * backoffice (poucas casas por fazenda) e filtra em código — um `FilterExpression`
 * no `Query` não leria menos do índice, só devolveria menos itens.
 */
export async function listarCasasAtivas(): Promise<Casa[]> {
  return (await listarCasas()).filter((casa) => casa.status === "ATIVA");
}

/**
 * Casa pelo slug (`GET /api/casas/{slug}`, UC-P01): `SLUG#<slug>` → `casaId` →
 * `CASA#<casaId>/META`. Duas leituras por chave, sem `Scan`. `undefined` se o slug
 * não existe — quem chama decide o que fazer com `RASCUNHO`/`INATIVA` (404, E2).
 */
export async function obterCasaPorSlug(slug: string): Promise<Casa | undefined> {
  const indice = await documentoDb.send(
    new GetCommand({ TableName: nomeTabela(), Key: chaveSlug(slug) }),
  );
  const casaId: unknown = indice.Item?.casaId;
  if (typeof casaId !== "string") return undefined;
  return obterCasa(casaId);
}

/** Limite de chaves por `BatchGetItem` do DynamoDB. */
const LIMITE_BATCH_GET = 100;
/** Quantas vezes reenviar chaves que o DynamoDB devolveu como não processadas. */
const TENTATIVAS_BATCH_GET = 3;

/**
 * Preços de várias casas em **uma** ida ao banco (`BatchGetItem`), em vez de um
 * `GetItem` por casa — a listagem da vitrine precisa do "a partir de" de cada card
 * (UC-P01) e N leituras sequenciais seriam o N+1 que este projeto evita.
 *
 * Casa sem item de preços, ou com item de forma inválida, simplesmente não aparece
 * no mapa: uma casa defeituosa não deve derrubar a listagem das outras. Chaves que o
 * DynamoDB devolve como `UnprocessedKeys` (throttle) são reenviadas até
 * `TENTATIVAS_BATCH_GET` vezes; se ainda sobrarem, lança — melhor um erro que uma
 * vitrine sem metade das casas.
 */
export async function obterConfigPrecosDeCasas(casaIds: string[]): Promise<Map<string, ConfigPrecos>> {
  const encontrados = new Map<string, ConfigPrecos>();

  for (let inicio = 0; inicio < casaIds.length; inicio += LIMITE_BATCH_GET) {
    let pendentes: Array<{ PK: string; SK: string }> | undefined = casaIds
      .slice(inicio, inicio + LIMITE_BATCH_GET)
      .map((casaId) => chavePrecos(casaId));

    for (let tentativa = 0; pendentes !== undefined && pendentes.length > 0; tentativa += 1) {
      if (tentativa >= TENTATIVAS_BATCH_GET) {
        throw new Error("BatchGetItem de preços não terminou: chaves não processadas após as tentativas.");
      }
      const resposta: BatchGetCommandOutput = await documentoDb.send(
        new BatchGetCommand({ RequestItems: { [nomeTabela()]: { Keys: pendentes } } }),
      );

      for (const item of resposta.Responses?.[nomeTabela()] ?? []) {
        const validado = configPrecosSchema.safeParse(item);
        if (validado.success) {
          encontrados.set((item.PK as string).slice("CASA#".length), validado.data);
        }
      }
      pendentes = resposta.UnprocessedKeys?.[nomeTabela()]?.Keys as
        | Array<{ PK: string; SK: string }>
        | undefined;
    }
  }

  return encontrados;
}

/** UC-A04, RN14: quantas versões anteriores dos preços ficam recuperáveis. */
export const LIMITE_HISTORICO_PRECOS = 5;

/** Preços de uma casa com os metadados de controle (`versao`, quem e quando). */
export interface PrecosArmazenados {
  config: ConfigPrecos;
  /** `0` enquanto o admin nunca salvou — o item nasce com os padrões zerados. */
  versao: number;
  atualizadoEm: string | undefined;
  atualizadoPor: string | undefined;
}

/**
 * `GetItem CASA#<casaId>/PRECOS` com `versao`/`atualizadoEm`/`atualizadoPor`
 * (UC-A04). `obterConfigPrecos` devolve só a configuração, que é tudo que a
 * cotação precisa; o backoffice precisa também da versão para o controle otimista.
 *
 * Item criado antes de existir `versao` (os padrões de `criarCasa`) conta como `0`.
 */
export async function obterPrecosArmazenados(casaId: string): Promise<PrecosArmazenados | undefined> {
  const resultado = await documentoDb.send(
    new GetCommand({ TableName: nomeTabela(), Key: chavePrecos(casaId) }),
  );
  if (resultado.Item === undefined) return undefined;

  const validado = configPrecosSchema.safeParse(resultado.Item);
  if (!validado.success) {
    throw new Error(`Item de preços de ${casaId} com formato inválido: ${validado.error.message}`);
  }
  const item = resultado.Item;
  return {
    config: validado.data,
    versao: typeof item.versao === "number" ? item.versao : 0,
    atualizadoEm: typeof item.atualizadoEm === "string" ? item.atualizadoEm : undefined,
    atualizadoPor: typeof item.atualizadoPor === "string" ? item.atualizadoPor : undefined,
  };
}

export function erroConflitoVersaoPrecos(): ErroHttp {
  return new ErroHttp(
    409,
    "CONFLITO_VERSAO",
    "Os preços foram alterados em outra aba. Recarregue para ver a versão atual.",
  );
}

/** `SK` do snapshot de uma versão. Preenchido com zeros para a ordem lexicográfica
 * ser a numérica — é o que permite pegar "as 5 mais recentes" com uma `Query`. */
function chaveHistoricoPrecos(casaId: string, versao: number): { PK: string; SK: string } {
  return { PK: `CASA#${casaId}`, SK: `PRECOS#V#${String(versao).padStart(6, "0")}` };
}

/**
 * `PUT /api/admin/casas/{casaId}/precos` (UC-A04): numa única transação,
 * 1. grava os preços novos, condicionados à `versaoAnterior` lida (`409` se outra
 *    aba salvou antes);
 * 2. guarda o snapshot anterior como `PRECOS#V#<versao>` (RN14) — exceto quando o
 *    anterior é o padrão zerado de `criarCasa` (`versaoAnterior === 0`), que não é
 *    dado do admin e só ocuparia uma das cinco vagas do histórico;
 * 3. marca `publicacaoPendente` na casa (RN13), sem tocar na `versao` dela — a
 *    versão da casa é a do `PUT /casas`, e mexer nela aqui geraria falso
 *    `CONFLITO_VERSAO` em quem edita a casa em outra aba.
 *
 * Depois da transação poda o histórico além do limite, em "melhor esforço": se a
 * poda falhar o salvamento já valeu, e a próxima escrita poda de novo.
 */
export async function salvarPrecos(
  casaId: string,
  novaConfig: ConfigPrecos,
  anterior: PrecosArmazenados,
  atualizadoPor: string,
  agora: string,
): Promise<number> {
  const novaVersao = anterior.versao + 1;
  const condicaoVersao =
    anterior.versao === 0 ? "attribute_not_exists(versao) OR versao = :v" : "versao = :v";

  const itens: NonNullable<TransactWriteCommandInput["TransactItems"]> = [
    {
      Put: {
        TableName: nomeTabela(),
        Item: {
          ...chavePrecos(casaId),
          ...novaConfig,
          versao: novaVersao,
          atualizadoEm: agora,
          atualizadoPor,
        },
        ConditionExpression: condicaoVersao,
        ExpressionAttributeValues: { ":v": anterior.versao },
      },
    },
    {
      Update: {
        TableName: nomeTabela(),
        Key: chaveCasa(casaId),
        ConditionExpression: "attribute_exists(PK)",
        UpdateExpression: "SET publicacaoPendente = :pendente",
        ExpressionAttributeValues: { ":pendente": true },
      },
    },
  ];
  if (anterior.versao > 0) {
    itens.push({
      Put: {
        TableName: nomeTabela(),
        Item: {
          ...chaveHistoricoPrecos(casaId, anterior.versao),
          ...anterior.config,
          versao: anterior.versao,
          atualizadoEm: anterior.atualizadoEm,
          atualizadoPor: anterior.atualizadoPor,
        },
      },
    });
  }

  try {
    await documentoDb.send(new TransactWriteCommand({ TransactItems: itens }));
  } catch (erro) {
    if (erro instanceof TransactionCanceledException) {
      const motivos = erro.CancellationReasons ?? [];
      // Índice 0 = preços (condição de versão); 1 = casa (`attribute_exists`).
      if (motivos[0]?.Code === "ConditionalCheckFailed") {
        throw erroConflitoVersaoPrecos();
      }
      if (motivos[1]?.Code === "ConditionalCheckFailed") {
        throw new ErroHttp(404, "NAO_ENCONTRADO", "Casa não encontrada.");
      }
    }
    throw erro;
  }

  await podarHistoricoPrecos(casaId).catch(() => undefined);
  return novaVersao;
}

/** Lista as chaves do histórico, da versão mais nova para a mais antiga. */
async function listarChavesHistoricoPrecos(casaId: string): Promise<Array<{ PK: string; SK: string }>> {
  const resultado = await documentoDb.send(
    new QueryCommand({
      TableName: nomeTabela(),
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefixo)",
      ExpressionAttributeValues: { ":pk": `CASA#${casaId}`, ":prefixo": "PRECOS#V#" },
      ProjectionExpression: "PK, SK",
      ScanIndexForward: false,
    }),
  );
  return (resultado.Items ?? []).map((item) => ({ PK: item.PK as string, SK: item.SK as string }));
}

async function podarHistoricoPrecos(casaId: string): Promise<void> {
  const excedentes = (await listarChavesHistoricoPrecos(casaId)).slice(LIMITE_HISTORICO_PRECOS);
  await Promise.all(
    excedentes.map((chave) =>
      documentoDb.send(new DeleteCommand({ TableName: nomeTabela(), Key: chave })),
    ),
  );
}

/**
 * Apaga todo o histórico de preços de uma casa. Chamado depois de `excluirCasa`
 * (a transação de exclusão não consegue incluir itens que ela ainda não conhece).
 * No máximo `LIMITE_HISTORICO_PRECOS` itens, então um laço simples basta.
 */
export async function apagarHistoricoPrecos(casaId: string): Promise<void> {
  const chaves = await listarChavesHistoricoPrecos(casaId);
  await Promise.all(
    chaves.map((chave) => documentoDb.send(new DeleteCommand({ TableName: nomeTabela(), Key: chave }))),
  );
}

/**
 * Preços padrão de uma casa recém-criada (UC-A02, "Implementação" → "Criação"):
 * tudo zerado. Não existe uma flag `validado` separada no item — `diariaBaseCentavos: 0`
 * já falha `validarConfigPrecos` por conta própria ("a diária base precisa ser maior
 * que zero"), o que basta para `avaliarCompletudeParaAtivar` (RN7) saber que a casa
 * não está pronta para ativar até o admin configurar os preços de verdade.
 */
function precosPadrao(casa: Pick<Casa, "capacidadeMaxima" | "hospedesInclusos">): ConfigPrecos {
  return {
    diariaBaseCentavos: 0,
    diariaFimDeSemanaCentavos: 0,
    diasFimDeSemana: [],
    temporadas: [],
    feriados: [],
    minNoitesPadrao: 1,
    maxNoites: 1,
    taxaLimpezaCentavos: 0,
    valorHospedeExtraPorNoiteCentavos: 0,
    capacidadeMaxima: casa.capacidadeMaxima,
    hospedesInclusos: casa.hospedesInclusos,
  };
}

/**
 * Cria a casa, o índice de slug e os preços padrão numa única transação
 * (UC-A02, RN3). A condição no item de slug é **o que garante a unicidade** —
 * nunca verificar com `GetItem` antes: duas criações simultâneas com o mesmo
 * slug passariam (armadilha nº 1 do UC). `SLUG_EM_USO` nunca é um `GetItem`
 * prévio, só o `409` desta condição falhando.
 */
export async function criarCasa(casa: Casa): Promise<void> {
  try {
    await documentoDb.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: nomeTabela(),
              Item: { ...chaveSlug(casa.slug), casaId: casa.casaId },
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
          {
            Put: {
              TableName: nomeTabela(),
              Item: { ...chaveCasa(casa.casaId), ...indiceOrdemCasas(casa.casaId, casa.ordem), ...casa },
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
          {
            Put: {
              TableName: nomeTabela(),
              Item: { ...chavePrecos(casa.casaId), ...precosPadrao(casa) },
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
        ],
      }),
    );
  } catch (erro) {
    // Índice 0 é sempre o item de slug (ver TransactItems acima) — colisão de
    // casaId (índice 1) é praticamente impossível com ULID, mas cairia no `throw erro`
    // genérico abaixo em vez de ser confundida com SLUG_EM_USO.
    if (
      erro instanceof TransactionCanceledException &&
      erro.CancellationReasons?.[0]?.Code === "ConditionalCheckFailed"
    ) {
      throw new ErroHttp(409, "SLUG_EM_USO", "Este endereço já está em uso por outra casa.");
    }
    throw erro;
  }
}

function erroConflitoVersao(): ErroHttp {
  return new ErroHttp(
    409,
    "CONFLITO_VERSAO",
    "Esta casa foi alterada em outra aba. Recarregue para ver a versão atual.",
  );
}

/**
 * `PUT /api/admin/casas/{casaId}` (UC-A02, E9): grava `casaAtualizada` inteira,
 * condicionando à `versaoAnterior` lida pelo handler — a mesma que o UC descreve
 * ("a escrita usa `ConditionExpression: versao = :versaoLida`").
 *
 * Quando o slug não mudou, é um único `PutItem` condicional. Quando mudou — e só
 * é permitido mudar em `RASCUNHO`, verificado pelo handler via
 * `ehEdicaoDeSlugPermitida` antes de chamar esta função — é a mesma ideia da
 * transação de `criarCasa`, trocando o slug antigo pelo novo e levando a mesma
 * condição de versão para dentro da transação.
 */
export async function atualizarCasa(
  casaAtualizada: Casa,
  versaoAnterior: number,
  slugAnterior: string,
): Promise<void> {
  const itemCasa = {
    ...chaveCasa(casaAtualizada.casaId),
    ...indiceOrdemCasas(casaAtualizada.casaId, casaAtualizada.ordem),
    ...casaAtualizada,
  };

  if (casaAtualizada.slug === slugAnterior) {
    try {
      await documentoDb.send(
        new PutCommand({
          TableName: nomeTabela(),
          Item: itemCasa,
          ConditionExpression: "versao = :versaoAnterior",
          ExpressionAttributeValues: { ":versaoAnterior": versaoAnterior },
        }),
      );
    } catch (erro) {
      if (erro instanceof ConditionalCheckFailedException) throw erroConflitoVersao();
      throw erro;
    }
    return;
  }

  try {
    await documentoDb.send(
      new TransactWriteCommand({
        TransactItems: [
          { Delete: { TableName: nomeTabela(), Key: chaveSlug(slugAnterior) } },
          {
            Put: {
              TableName: nomeTabela(),
              Item: { ...chaveSlug(casaAtualizada.slug), casaId: casaAtualizada.casaId },
              ConditionExpression: "attribute_not_exists(PK)",
            },
          },
          {
            Put: {
              TableName: nomeTabela(),
              Item: itemCasa,
              ConditionExpression: "versao = :versaoAnterior",
              ExpressionAttributeValues: { ":versaoAnterior": versaoAnterior },
            },
          },
        ],
      }),
    );
  } catch (erro) {
    if (erro instanceof TransactionCanceledException) {
      // Índices 1 e 2 — ver TransactItems acima (0 é o Delete do slug antigo,
      // sem condição, então nunca falha por conta própria).
      if (erro.CancellationReasons?.[1]?.Code === "ConditionalCheckFailed") {
        throw new ErroHttp(409, "SLUG_EM_USO", "Este endereço já está em uso por outra casa.");
      }
      if (erro.CancellationReasons?.[2]?.Code === "ConditionalCheckFailed") {
        throw erroConflitoVersao();
      }
    }
    throw erro;
  }
}

/**
 * `POST /api/admin/casas/{casaId}/status` (UC-A02, RN7 validado pelo handler,
 * não aqui): grava o novo `status` e incrementa `versao` **atomicamente**
 * (`versao = versao + :um`), sem receber uma `versaoAnterior` do chamador —
 * esta rota não tem o conceito de "versão lida" que `PUT` tem.
 *
 * Incrementar `versao` aqui é o que faz um `PUT` concorrente, que leu a casa
 * antes desta troca de status, falhar com `CONFLITO_VERSAO` em vez de
 * sobrescrever o status silenciosamente de volta ao valor antigo.
 */
export async function alterarStatusCasa(
  casaId: string,
  novoStatus: StatusCasa,
  atualizadoPor: string,
  agora: string,
): Promise<void> {
  await documentoDb.send(
    new UpdateCommand({
      TableName: nomeTabela(),
      Key: chaveCasa(casaId),
      ConditionExpression: "attribute_exists(PK)",
      UpdateExpression:
        "SET #status = :status, versao = versao + :um, publicacaoPendente = :pendente, " +
        "atualizadoEm = :agora, atualizadoPor = :por",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: {
        ":status": novoStatus,
        ":um": 1,
        ":pendente": true,
        ":agora": agora,
        ":por": atualizadoPor,
      },
    }),
  );
}

/**
 * Padrões de `CONFIG/GERAL` por campo, aplicados quando o item (ou o campo) ainda
 * não existe no banco — `CONFIG/GERAL` não tem escrita alguma até UC-A13 (Fase 2),
 * então hoje **todo** ambiente cai nestes valores.
 *
 * Só os quatro primeiros têm "padrão" de fato documentado (UC-A13). Os demais —
 * identidade, contato, política de cancelamento, textos legais — não têm valor
 * de sistema sensato (são conteúdo do proprietário, `[DEFINIR]` em
 * docs/06-planejamento/02-pendencias-definir.md), e caem no vazio do próprio
 * tipo (string vazia, array vazio, `false`) em vez de um valor inventado.
 */
const CONFIG_GERAL_PADRAO: ConfigGeral = {
  prazoSolicitacaoHoras: 48,
  antecedenciaMinimaDias: 1,
  janelaReservaMeses: 12,
  horarioCheckin: "14:00",
  horarioCheckout: "12:00",
  maxSolicitacoesPendentesPorEmail: 3,
  nomeFazenda: "",
  // Contato do proprietário (público por natureza: aparece no botão e no rodapé). Valor
  // inicial até a Fase 2 permitir editar; quando o item existir no banco, ele prevalece.
  whatsapp: "+5531999409956",
  emailContato: "wallacepa@gmail.com",
  emailAdmin: "",
  emailRemetente: "",
  emailResponder: "",
  faixasCancelamento: [],
  devolveTaxaLimpeza: false,
  textoCancelamento: "",
  textoPrivacidade: PRIVACIDADE_PADRAO,
  textoTermos: TERMOS_PADRAO,
  textoRegrasGerais: "",
  faq: [],
};

/**
 * `GetItem CONFIG/GERAL`, sempre com todos os campos presentes — nunca `undefined`,
 * mesmo que o item não exista ainda no banco. Fonte única dos padrões: tanto
 * `GET /api/config-publica` (UC-A13, RN14) quanto `POST /api/cotacao` (UC-P03)
 * leem daqui, cada um usando só os campos que precisa.
 */
export async function obterConfigGeral(): Promise<ConfigGeral> {
  return (await obterConfigGeralVersionada()).config;
}

export interface ConfigGeralVersionada {
  config: ConfigGeral;
  /** `0` enquanto nada foi salvo. */
  versao: number;
  atualizadoEm?: string;
}

export async function obterConfigGeralVersionada(): Promise<ConfigGeralVersionada> {
  const resultado = await documentoDb.send(
    new GetCommand({ TableName: nomeTabela(), Key: { PK: "CONFIG", SK: "GERAL" } }),
  );

  const salvo = { ...(resultado.Item ?? {}) } as Record<string, unknown>;
  const { versao, atualizadoEm } = salvo;
  for (const chave of ["PK", "SK", "versao", "atualizadoEm", "atualizadoPor"]) delete salvo[chave];
  return {
    config: { ...CONFIG_GERAL_PADRAO, ...(salvo as Partial<ConfigGeral>) },
    versao: typeof versao === "number" ? versao : 0,
    ...(typeof atualizadoEm === "string" ? { atualizadoEm } : {}),
  };
}

/** `false` se alguém salvou depois da versão lida (E13). */
export async function salvarConfigGeral(
  config: ConfigGeral,
  versaoLida: number,
  autor: string,
  agoraIso: string,
): Promise<boolean> {
  try {
    await documentoDb.send(
      new PutCommand({
        TableName: nomeTabela(),
        Item: { PK: "CONFIG", SK: "GERAL", ...config, versao: versaoLida + 1, atualizadoPor: autor, atualizadoEm: agoraIso },
        ConditionExpression: versaoLida === 0 ? "attribute_not_exists(versao)" : "versao = :versao",
        ...(versaoLida === 0 ? {} : { ExpressionAttributeValues: { ":versao": versaoLida } }),
      }),
    );
    return true;
  } catch (erro) {
    if ((erro as { name?: string }).name === "ConditionalCheckFailedException") return false;
    throw erro;
  }
}

/**
 * `Query PK = OCUPACAO#<casaId>, SK BETWEEN NOITE#<de> AND NOITE#<ate>`, paginando
 * até esgotar o intervalo (até 13 meses ≈ 400 itens — algumas páginas, no máximo).
 *
 * `ProjectionExpression` pede só o necessário para decidir livre/ocupado: trazer o
 * item inteiro arriscaria vazar `refId` numa refatoração futura (UC-P02).
 */
export async function consultarOcupacoes(
  casaId: string,
  de: string,
  ate: string,
): Promise<ItemOcupacao[]> {
  const itens: ItemOcupacao[] = [];
  let chaveExclusiva: Record<string, unknown> | undefined;

  do {
    const pagina = await documentoDb.send(
      new QueryCommand({
        TableName: nomeTabela(),
        KeyConditionExpression: "PK = :pk AND SK BETWEEN :de AND :ate",
        ProjectionExpression: "SK, pendente, expiraEm",
        ExpressionAttributeValues: {
          ":pk": `OCUPACAO#${casaId}`,
          ":de": `NOITE#${de}`,
          ":ate": `NOITE#${ate}`,
        },
        ExclusiveStartKey: chaveExclusiva,
      }),
    );

    itens.push(...((pagina.Items ?? []) as ItemOcupacao[]));
    chaveExclusiva = pagina.LastEvaluatedKey;
  } while (chaveExclusiva !== undefined);

  return itens;
}

/**
 * `Query PK = OCUPACAO#<casaId>, SK >= NOITE#<deInclusive>`, sem limite
 * superior — `Limit: 1` porque só interessa saber se existe, não quantas
 * (UC-A02, "Implementação" → "Exclusão", passo 2: "se houver qualquer
 * ocupação futura, 409"). Cobre reserva, bloqueio e importação de iCal pela
 * mesma `PK` — nenhum desses UCs escreve `OCUPACAO#` ainda, então hoje isto
 * sempre devolve `false`, mas a verificação já é real, não um placeholder.
 */
export async function existeOcupacaoFutura(casaId: string, deInclusive: string): Promise<boolean> {
  const resultado = await documentoDb.send(
    new QueryCommand({
      TableName: nomeTabela(),
      KeyConditionExpression: "PK = :pk AND SK >= :de",
      ExpressionAttributeValues: { ":pk": `OCUPACAO#${casaId}`, ":de": `NOITE#${deInclusive}` },
      ProjectionExpression: "SK",
      Limit: 1,
    }),
  );
  return (resultado.Items?.length ?? 0) > 0;
}

/**
 * `DELETE /api/admin/casas/{casaId}` (UC-A02, RN14): apaga a casa, os preços
 * e o índice de slug numa única transação. `existeOcupacaoFutura` (RN14) já
 * foi checado pelo handler antes de chamar isto — aqui não há condição além
 * de `attribute_exists(PK)` no item principal, defesa contra uma exclusão
 * concorrente que já tenha apagado a mesma casa.
 *
 * O que o UC pede e ainda não é feito aqui: apagar as fotos do S3 (`lib/s3.ts`
 * já existe, UC-A03, mas esta função ainda não chama `apagarObjeto` para cada
 * uma) e as ocupações passadas em lote (sempre vazio hoje, pelo mesmo motivo
 * de `existeOcupacaoFutura`). Os dois são "best-effort" no próprio texto do
 * UC — não bloqueiam a exclusão do item principal, por isso ficam para
 * quando houver o que de fato limpar.
 */
export async function excluirCasa(casa: Pick<Casa, "casaId" | "slug">): Promise<void> {
  await documentoDb.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Delete: {
            TableName: nomeTabela(),
            Key: chaveCasa(casa.casaId),
            ConditionExpression: "attribute_exists(PK)",
          },
        },
        { Delete: { TableName: nomeTabela(), Key: chavePrecos(casa.casaId) } },
        { Delete: { TableName: nomeTabela(), Key: chaveSlug(casa.slug) } },
      ],
    }),
  );
}

/**
 * `POST /api/admin/casas/{casaId}/fotos` (UC-A03): grava `novasFotos` (o
 * array inteiro, já com a nova foto incluída e a exclusividade de
 * `principal` resolvida pelo handler — RN7) e incrementa `versao`
 * atomicamente, mesmo padrão de `alterarStatusCasa`.
 *
 * `size(fotos) < :limite` na própria condição da escrita é o que fecha a
 * mesma brecha de corrida que a unicidade de slug em `criarCasa` já evita
 * (armadilha nº 1 do UC-A02): sem isso, duas chamadas concorrentes que leem
 * 39 fotos cada uma passariam pela checagem de RN1 do handler e as duas
 * escreveriam, chegando a 41. Em caso de falha, um `GetItem` extra (só no
 * caminho de erro, raro) decide se o motivo foi RN1 (`422 LIMITE_FOTOS`) ou
 * concorrência de versão (`409 CONFLITO_VERSAO`) — a condição composta não
 * diz qual das duas falhou.
 */
export async function registrarFoto(
  casaId: string,
  novasFotos: Foto[],
  versaoAnterior: number,
  agora: string,
  atualizadoPor: string,
): Promise<void> {
  try {
    await documentoDb.send(
      new UpdateCommand({
        TableName: nomeTabela(),
        Key: chaveCasa(casaId),
        ConditionExpression:
          "attribute_exists(PK) AND versao = :versaoAnterior AND size(fotos) < :limite",
        UpdateExpression:
          "SET fotos = :fotos, versao = versao + :um, publicacaoPendente = :pendente, " +
          "atualizadoEm = :agora, atualizadoPor = :por",
        ExpressionAttributeValues: {
          ":versaoAnterior": versaoAnterior,
          ":limite": LIMITE_FOTOS_POR_CASA,
          ":fotos": novasFotos,
          ":um": 1,
          ":pendente": true,
          ":agora": agora,
          ":por": atualizadoPor,
        },
      }),
    );
  } catch (erro) {
    if (erro instanceof ConditionalCheckFailedException) {
      const casaAtual = await obterCasa(casaId);
      if (casaAtual !== undefined && casaAtual.fotos.length >= LIMITE_FOTOS_POR_CASA) {
        throw new ErroHttp(
          422,
          "LIMITE_FOTOS",
          `Limite de ${LIMITE_FOTOS_POR_CASA} fotos por casa atingido.`,
        );
      }
      throw erroConflitoVersao();
    }
    throw erro;
  }
}

/**
 * `PUT .../fotos/ordem`, `PUT .../fotos/{fotoId}` e `DELETE .../fotos/{fotoId}`
 * (UC-A03): substitui o array de fotos inteiro e incrementa `versao`.
 *
 * Diferente de `registrarFoto`, sem a condição de `size(fotos)`: estas três
 * operações nunca aumentam o número de fotos, então RN1 não está em jogo. A
 * condição de versão é o que protege de duas abas editando a galeria ao mesmo
 * tempo — sem ela, a segunda gravação desfaria a primeira (ex.: reviver uma
 * foto recém-excluída, cujo objeto o S3 já apagou).
 */
export async function substituirFotos(
  casaId: string,
  fotos: Foto[],
  versaoAnterior: number,
  agora: string,
  atualizadoPor: string,
): Promise<void> {
  try {
    await documentoDb.send(
      new UpdateCommand({
        TableName: nomeTabela(),
        Key: chaveCasa(casaId),
        ConditionExpression: "attribute_exists(PK) AND versao = :versaoAnterior",
        UpdateExpression:
          "SET fotos = :fotos, versao = versao + :um, publicacaoPendente = :pendente, " +
          "atualizadoEm = :agora, atualizadoPor = :por",
        ExpressionAttributeValues: {
          ":versaoAnterior": versaoAnterior,
          ":fotos": fotos,
          ":um": 1,
          ":pendente": true,
          ":agora": agora,
          ":por": atualizadoPor,
        },
      }),
    );
  } catch (erro) {
    if (erro instanceof ConditionalCheckFailedException) throw erroConflitoVersao();
    throw erro;
  }
}
