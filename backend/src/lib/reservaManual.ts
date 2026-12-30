/**
 * Persistência da reserva manual (UC-A11): nasce firme, sem prazo nem `ttl`, e disputa as noites
 * com a MESMA condição do site, então nunca passa por cima de um pedido válido.
 */
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { formatarInstanteIso } from "@recanto/shared";

import type { Reserva } from "../domain/reservas";
import { consultarOcupacoesDetalhadas } from "./bloqueios";
import { chaveOcupacao, documentoDb, ehConflitoDeTransacao, nomeTabela } from "./db";
import { registroDeProcura } from "./demanda";
import { chaveReserva, indiceReserva, type ItemTransacao } from "./reservas";

/** Limite do DynamoDB para uma transação. */
const MAXIMO_DE_ITENS_POR_TRANSACAO = 100;

export type ResultadoDaGravacao = "OK" | "DATAS_INDISPONIVEIS" | "VERSAO_ANTIGA" | "MUDANCA_GRANDE_DEMAIS" | "CONFLITO_TRANSACAO";

/** A noite só entra se estiver livre ou se for uma pendência já vencida (R4). */
function ocuparNoite(casaId: string, reservaId: string, data: string, agoraIso: string): ItemTransacao {
  return {
    Put: {
      TableName: nomeTabela(),
      Item: { ...chaveOcupacao(casaId, data), casaId, data, tipo: "RESERVA", refId: reservaId, pendente: false },
      ConditionExpression: "attribute_not_exists(PK) OR (pendente = :verdadeiro AND expiraEm < :agora)",
      ExpressionAttributeValues: { ":verdadeiro": true, ":agora": agoraIso },
    },
  };
}

/** Qual condição falhou decide a resposta; o item da reserva é sempre o primeiro. */
async function enviar(itens: ItemTransacao[]): Promise<ResultadoDaGravacao> {
  try {
    await documentoDb.send(new TransactWriteCommand({ TransactItems: itens }));
    return "OK";
  } catch (erro) {
    if (!(erro instanceof TransactionCanceledException)) throw erro;
    const motivos = erro.CancellationReasons ?? [];
    if (motivos[0]?.Code === "ConditionalCheckFailed") return "VERSAO_ANTIGA";
    if (motivos.some((motivo) => motivo.Code === "ConditionalCheckFailed")) return "DATAS_INDISPONIVEIS";
    if (ehConflitoDeTransacao(erro)) return "CONFLITO_TRANSACAO";
    throw erro;
  }
}

export async function criarReservaManual(reserva: Reserva, agora: Date): Promise<ResultadoDaGravacao> {
  const agoraIso = formatarInstanteIso(agora);
  return enviar([
    {
      Put: {
        TableName: nomeTabela(),
        Item: { ...chaveReserva(reserva.reservaId), ...indiceReserva(reserva), ...reserva },
        ConditionExpression: "attribute_not_exists(PK)",
      },
    },
    ...reserva.noites.map((data) => ocuparNoite(reserva.casaId, reserva.reservaId, data, agoraIso)),
    registroDeProcura({
      casaId: reserva.casaId,
      checkin: reserva.checkin,
      checkout: reserva.checkout,
      tipo: "RESERVA",
      origem: "MANUAL",
      criadoEm: agoraIso,
    }),
  ]);
}

/**
 * Regrava a reserva e troca só as noites que mudaram, numa única transação: ou muda tudo, ou
 * nada. Liberar e ocupar em chamadas separadas deixaria outra pessoa pegar a data no meio.
 */
export async function regravarReserva(
  anterior: Reserva,
  nova: Reserva,
  versaoLida: number,
  agora: Date,
): Promise<ResultadoDaGravacao> {
  const agoraIso = formatarInstanteIso(agora);
  const antigas = new Set(anterior.noites);
  const novas = new Set(nova.noites);

  const ultima = anterior.noites.at(-1) ?? anterior.checkin;
  const ocupacoes = await consultarOcupacoesDetalhadas(anterior.casaId, anterior.checkin, ultima);
  // Só apaga o que ainda é desta reserva: uma noite que mudou de dono fica como está.
  const aLiberar = ocupacoes
    .filter((o) => o.tipo === "RESERVA" && o.refId === anterior.reservaId && !novas.has(o.data))
    .map((o) => o.data);
  const aOcupar = nova.noites.filter((data) => !antigas.has(data));

  if (1 + aLiberar.length + aOcupar.length > MAXIMO_DE_ITENS_POR_TRANSACAO) return "MUDANCA_GRANDE_DEMAIS";

  return enviar([
    {
      Put: {
        TableName: nomeTabela(),
        Item: { ...chaveReserva(nova.reservaId), ...indiceReserva(nova), ...nova },
        ConditionExpression: "#status = :status AND (attribute_not_exists(versao) OR versao = :versao)",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":status": anterior.status, ":versao": versaoLida },
      },
    },
    ...aLiberar.map(
      (data): ItemTransacao => ({
        Delete: {
          TableName: nomeTabela(),
          Key: chaveOcupacao(anterior.casaId, data),
          ConditionExpression: "refId = :reservaId",
          ExpressionAttributeValues: { ":reservaId": anterior.reservaId },
        },
      }),
    ),
    ...aOcupar.map((data) => ocuparNoite(nova.casaId, nova.reservaId, data, agoraIso)),
  ]);
}
