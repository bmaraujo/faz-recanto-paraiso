/**
 * Persistência da fila de espera (UC-P09, UC-A17). Item `ESPERA#<id>/META` com
 * `GSI1PK = ESPERA#<casaId>` e `GSI1SK = <criadoEm>#<id>`: a ordem de chegada vem do índice.
 * Nunca cria `OCUPACAO#`: estar na fila não segura noite nenhuma.
 */
import { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { calcularCotacao, ehErroCotacao, formatarInstanteIso, hojeEmSaoPaulo, montarUrlWhatsApp, mensagemDeCasa } from "@recanto/shared";

import {
  DIAS_DE_RETENCAO,
  calcularExpiraEm,
  ttlEmSegundos,
  type Reserva,
} from "../domain/reservas";
import { periodosSeSobrepoem, type EntradaDaFila, type StatusFila } from "../domain/fila";
import { consultarOcupacoes, documentoDb, nomeTabela, obterConfigGeral, obterConfigPrecos } from "./db";
import { registroDeProcura } from "./demanda";
import { chaveAntiabuso, criarReservaPendente, type ItemTransacao } from "./reservas";
import { hashDoEmail } from "./token";

export function chaveEspera(esperaId: string): { PK: string; SK: string } {
  return { PK: `ESPERA#${esperaId}`, SK: "META" };
}

function indiceEspera(entrada: Pick<EntradaDaFila, "casaId" | "criadoEm" | "esperaId">) {
  return { GSI1PK: `ESPERA#${entrada.casaId}`, GSI1SK: `${entrada.criadoEm}#${entrada.esperaId}` };
}

/** Contador de entradas ativas de um e-mail: mesmo item do antiabuso, campo próprio. */
const DIAS_DO_CONTADOR = 7;

export async function obterEntradaDaFila(esperaId: string): Promise<EntradaDaFila | undefined> {
  const r = await documentoDb.send(new GetCommand({ TableName: nomeTabela(), Key: chaveEspera(esperaId) }));
  return r.Item === undefined ? undefined : (r.Item as unknown as EntradaDaFila);
}

/** Entradas de uma casa por ordem de chegada (a do GSI1), opcionalmente só as que aguardam. */
export async function listarFilaDaCasa(casaId: string, apenasAguardando = true): Promise<EntradaDaFila[]> {
  const itens: EntradaDaFila[] = [];
  let chave: Record<string, unknown> | undefined;
  do {
    const pagina = await documentoDb.send(
      new QueryCommand({
        TableName: nomeTabela(),
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :pk",
        ...(apenasAguardando
          ? { FilterExpression: "#status = :aguardando", ExpressionAttributeNames: { "#status": "status" } }
          : {}),
        ExpressionAttributeValues: { ":pk": `ESPERA#${casaId}`, ...(apenasAguardando ? { ":aguardando": "AGUARDANDO" } : {}) },
        ExclusiveStartKey: chave,
      }),
    );
    itens.push(...((pagina.Items ?? []) as unknown as EntradaDaFila[]));
    chave = pagina.LastEvaluatedKey;
  } while (chave !== undefined);
  return itens;
}

export type ResultadoDaEntrada = "OK" | "LIMITE_POR_EMAIL" | "FILA_CHEIA";

/**
 * Grava a entrada se o e-mail e a casa ainda têm vaga. Os limites são "melhor esforço":
 * a contagem por casa lê antes de gravar, então duas entradas simultâneas podem passar
 * do limite por 1 ou 2. É aceitável — a fila não segura nada, só ordena interesse.
 */
export async function entrarNaFila(entrada: EntradaDaFila, maxPorEmail: number, maxPorCasa: number, agora: Date): Promise<ResultadoDaEntrada> {
  const naCasa = await listarFilaDaCasa(entrada.casaId);
  if (naCasa.length >= maxPorCasa) return "FILA_CHEIA";

  try {
    await documentoDb.send(
      new UpdateCommand({
        TableName: nomeTabela(),
        Key: chaveAntiabuso(hashDoEmail(entrada.hospede.email)),
        UpdateExpression: "ADD fila :um SET ultimaEm = :agora, #ttl = :ttl",
        ConditionExpression: "attribute_not_exists(fila) OR fila < :maximo",
        ExpressionAttributeNames: { "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":um": 1,
          ":maximo": maxPorEmail,
          ":agora": formatarInstanteIso(agora),
          ":ttl": ttlEmSegundos(agora, DIAS_DO_CONTADOR),
        },
      }),
    );
  } catch (erro) {
    if ((erro as { name?: string }).name === "ConditionalCheckFailedException") return "LIMITE_POR_EMAIL";
    throw erro;
  }

  await documentoDb.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: nomeTabela(),
            Item: {
              ...chaveEspera(entrada.esperaId),
              ...indiceEspera(entrada),
              ...entrada,
              ttl: ttlEmSegundos(new Date(entrada.expiraEm), DIAS_DE_RETENCAO),
            },
            ConditionExpression: "attribute_not_exists(PK)",
          },
        },
        registroDeProcura({
          casaId: entrada.casaId,
          checkin: entrada.checkin,
          checkout: entrada.checkout,
          tipo: "FILA",
          origem: "SITE",
          criadoEm: entrada.criadoEm,
        }),
      ],
    }),
  );
  return "OK";
}

/** Libera uma vaga do e-mail. Melhor esforço, como o contador de reservas. */
async function liberarVagaDoEmail(email: string, agora: Date): Promise<void> {
  try {
    await documentoDb.send(
      new UpdateCommand({
        TableName: nomeTabela(),
        Key: chaveAntiabuso(hashDoEmail(email)),
        UpdateExpression: "ADD fila :menosUm SET ultimaEm = :agora",
        ConditionExpression: "attribute_exists(fila) AND fila > :zero",
        ExpressionAttributeValues: { ":menosUm": -1, ":zero": 0, ":agora": formatarInstanteIso(agora) },
      }),
    );
  } catch (erro) {
    if ((erro as { name?: string }).name !== "ConditionalCheckFailedException") throw erro;
  }
}

/**
 * Muda o estado de uma entrada que ainda AGUARDA (condição no banco: só sai de
 * `AGUARDANDO`). `true` se mudou, `false` se já não estava aguardando (idempotente).
 */
export async function encerrarEntrada(
  entrada: Pick<EntradaDaFila, "esperaId" | "hospede">,
  para: Exclude<StatusFila, "AGUARDANDO" | "PROMOVIDA">,
  agora: Date,
): Promise<boolean> {
  try {
    await documentoDb.send(
      new UpdateCommand({
        TableName: nomeTabela(),
        Key: chaveEspera(entrada.esperaId),
        UpdateExpression: "SET #status = :para, atualizadoEm = :agora",
        ConditionExpression: "#status = :aguardando",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":para": para, ":agora": formatarInstanteIso(agora), ":aguardando": "AGUARDANDO" },
      }),
    );
  } catch (erro) {
    if ((erro as { name?: string }).name === "ConditionalCheckFailedException") return false;
    throw erro;
  }
  await liberarVagaDoEmail(entrada.hospede.email, agora);
  return true;
}

/** Uma reserva foi confirmada: quem aguardava por qualquer uma daquelas noites já não tem o que esperar. */
/**
 * Marca, sem encerrar, quem aguardava as datas que acabaram de ser confirmadas. Devolve quantas
 * entradas ficaram para o admin avisar. Idempotente: marcar de novo não muda a data original.
 */
export async function marcarFilaParaAvisar(casaId: string, checkin: string, checkout: string, agora: Date): Promise<number> {
  const fila = await listarFilaDaCasa(casaId);
  let marcadas = 0;
  for (const entrada of fila) {
    if (!periodosSeSobrepoem(entrada, { checkin, checkout })) continue;
    try {
      await documentoDb.send(
        new UpdateCommand({
          TableName: nomeTabela(),
          Key: chaveEspera(entrada.esperaId),
          UpdateExpression: "SET datasConfirmadasEm = if_not_exists(datasConfirmadasEm, :agora), atualizadoEm = :agora",
          ConditionExpression: "#status = :aguardando",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":agora": formatarInstanteIso(agora), ":aguardando": "AGUARDANDO" },
        }),
      );
      marcadas += 1;
    } catch (erro) {
      // Mudou de estado no meio do caminho (saiu, foi promovida): não há mais a quem avisar.
      if ((erro as { name?: string }).name !== "ConditionalCheckFailedException") throw erro;
    }
  }
  return marcadas;
}

export async function encerrarFilaDoPeriodo(casaId: string, checkin: string, checkout: string, agora: Date): Promise<number> {
  const fila = await listarFilaDaCasa(casaId);
  let encerradas = 0;
  for (const entrada of fila) {
    if (!periodosSeSobrepoem(entrada, { checkin, checkout })) continue;
    if (await encerrarEntrada(entrada, "ENCERRADA", agora)) encerradas += 1;
  }
  return encerradas;
}

/**
 * Promove, por ordem de chegada, a(s) entrada(s) cujas noites ficaram todas livres
 * (ADR-014, "Promoção"). Cada promoção é uma transação única: cria a reserva
 * `SOLICITADA` (origem `FILA`, 48 h) e marca a entrada `PROMOVIDA`. A primeira promovida
 * segura as noites; as seguintes que se sobrepõem a ela falham na condição da noite e
 * continuam aguardando — sem lógica à parte para "quem estava na frente".
 *
 * A reserva reaproveita o token da entrada: o mesmo link que a pessoa já tem passa a
 * mostrar a reserva (não há e-mail nesta fase para entregar um token novo).
 */
export async function promoverFilaDaCasa(casaId: string, agora: Date): Promise<string[]> {
  const fila = await listarFilaDaCasa(casaId);
  if (fila.length === 0) return [];

  const [configGeral, configPrecos] = await Promise.all([obterConfigGeral(), obterConfigPrecos(casaId)]);
  if (configPrecos === undefined) return [];

  const promovidas: string[] = [];
  const ordenada = [...fila].sort((a, b) => `${a.criadoEm}#${a.esperaId}`.localeCompare(`${b.criadoEm}#${b.esperaId}`));

  for (const entrada of ordenada) {
    if (new Date(entrada.expiraEm).getTime() <= agora.getTime()) {
      await encerrarEntrada(entrada, "EXPIRADA", agora);
      continue;
    }

    // Datas confirmadas para outra pessoa: só sai da fila quando o admin avisar (ou a pessoa sair).
    if (entrada.datasConfirmadasEm !== undefined) continue;

    const ocupacoes = await consultarOcupacoes(casaId, entrada.checkin, entrada.checkout);
    const algumaOcupada = entrada.noites.some((noite) =>
      ocupacoes.some(
        (o) => o.SK === `NOITE#${noite}` && (o.pendente !== true || o.expiraEm === undefined || new Date(o.expiraEm).getTime() > agora.getTime()),
      ),
    );
    if (algumaOcupada) continue;

    const cotacao = calcularCotacao(configPrecos, {
      checkin: entrada.checkin,
      checkout: entrada.checkout,
      hospedes: entrada.hospedes,
      hoje: hojeEmSaoPaulo(agora),
      configGeral,
    });
    if (ehErroCotacao(cotacao)) {
      // Já não dá para reservar essas datas (ex.: antecedência mínima): sai da fila.
      await encerrarEntrada(entrada, "EXPIRADA", agora);
      continue;
    }

    const expiraEm = calcularExpiraEm({ agora, prazoHoras: configGeral.prazoSolicitacaoHoras, checkin: entrada.checkin, horarioCheckin: configGeral.horarioCheckin });
    if (expiraEm === undefined) {
      await encerrarEntrada(entrada, "EXPIRADA", agora);
      continue;
    }

    const agoraIso = formatarInstanteIso(agora);
    const reserva: Reserva = {
      // O mesmo ULID da entrada: `ESPERA#<id>` e `RESERVA#<id>` são itens distintos, e o código
      // de 8 caracteres que a pessoa já viu continua valendo para a reserva.
      reservaId: entrada.esperaId,
      casaId,
      casaNome: entrada.casaNome,
      status: "SOLICITADA",
      origem: "FILA",
      checkin: entrada.checkin,
      checkout: entrada.checkout,
      noites: entrada.noites,
      hospedes: entrada.hospedes,
      hospede: entrada.hospede,
      valores: cotacao,
      pagamento: { situacao: "NAO_REGISTRADO" },
      tokenAcessoHash: entrada.tokenAcessoHash,
      expiraEm: formatarInstanteIso(expiraEm),
      historico: [{ de: null, para: "SOLICITADA", em: agoraIso, por: "SISTEMA", motivo: "Promovida da fila de espera" }],
      emailsEnviados: [],
      criadoEm: agoraIso,
      atualizadoEm: agoraIso,
    };

    const marcarPromovida: ItemTransacao = {
      Update: {
        TableName: nomeTabela(),
        Key: chaveEspera(entrada.esperaId),
        UpdateExpression: "SET #status = :promovida, reservaId = :reservaId, atualizadoEm = :agora",
        ConditionExpression: "#status = :aguardando",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":promovida": "PROMOVIDA", ":reservaId": reserva.reservaId, ":aguardando": "AGUARDANDO", ":agora": agoraIso },
      },
    };

    const resultado = await criarReservaPendente(reserva, hashDoEmail(entrada.hospede.email), configGeral.maxSolicitacoesPendentesPorEmail, agora, [marcarPromovida]);
    if (resultado === "OK") {
      await liberarVagaDoEmail(entrada.hospede.email, agora);
      promovidas.push(reserva.reservaId);
    }
  }
  return promovidas;
}

/** Link do WhatsApp da reserva em que a entrada se transformou (a tela de acompanhamento o mostra). */
export function urlWhatsAppDaPromocao(whatsapp: string, entrada: EntradaDaFila): string | undefined {
  return montarUrlWhatsApp(
    whatsapp,
    mensagemDeCasa({ nomeDaCasa: entrada.casaNome, checkin: entrada.checkin, checkout: entrada.checkout, hospedes: entrada.hospedes, ...(entrada.reservaId === undefined ? {} : { reservaId: entrada.reservaId }) }),
  );
}
