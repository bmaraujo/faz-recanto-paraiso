/**
 * Persistência de reservas (UC-P04, UC-P06, UC-A07..A09): o item `RESERVA#<id>/META`, as
 * ocupações das noites e o contador antiabuso, sempre na mesma transação.
 *
 * As garantias vêm das CONDIÇÕES de cada escrita, não de leituras anteriores
 * (docs/03-tecnico/05-concorrencia-e-idempotencia.md): uma leitura serve à mensagem de
 * erro; quem impede a dupla reserva é a condição da noite.
 */
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { formatarInstanteIso } from "@recanto/shared";

import {
  DIAS_DE_RETENCAO,
  origensPermitidas,
  ttlEmSegundos,
  type EntradaDoHistorico,
  type Reserva,
  type StatusReserva,
} from "../domain/reservas";
import { consultarOcupacoesDetalhadas } from "./bloqueios";
import { chaveOcupacao, documentoDb, ehConflitoDeTransacao, nomeTabela } from "./db";
import { registroDeProcura } from "./demanda";
import { ErroHttp } from "./erros";

export type ItemTransacao = NonNullable<TransactWriteCommandInput["TransactItems"]>[number];

export function chaveReserva(reservaId: string): { PK: string; SK: string } {
  return { PK: `RESERVA#${reservaId}`, SK: "META" };
}

export function chaveAntiabuso(hashEmail: string): { PK: string; SK: string } {
  return { PK: `ANTIABUSO#${hashEmail}`, SK: "META" };
}

/** GSI1 da reserva: lista por período de check-in, sem `Scan` (modelo de dados, seção 4). */
export function indiceReserva(reserva: Pick<Reserva, "checkin" | "reservaId">) {
  return { GSI1PK: "RESERVA", GSI1SK: `${reserva.checkin}#${reserva.reservaId}` };
}

/** O contador antiabuso some sozinho depois de 7 dias sem uso (modelo de dados, seção 8). */
const DIAS_DO_CONTADOR_ANTIABUSO = 7;

export type ResultadoCriacao = "OK" | "LIMITE_ATINGIDO" | "DATAS_INDISPONIVEIS" | "CONFLITO_TRANSACAO";

/**
 * Cria a reserva `SOLICITADA`, as ocupações pendentes e incrementa o contador do e-mail,
 * numa única transação (UC-P04, passo 7.7). Tudo ou nada.
 *
 * Cada noite só entra se estiver livre ou se for uma pendência já vencida (R4): é a
 * condição que impede a dupla reserva sob corrida. `expiraEm < :agora` compara strings
 * ISO no mesmo formato e fuso (`formatarInstanteIso`), então a ordem textual é a cronológica.
 *
 * Itens: 1 reserva + N noites + 1 registro de procura + 1 contador. Com 60 noites são 63, dentro dos 100
 * que uma transação aceita.
 */
export async function criarReservaPendente(
  reserva: Reserva,
  hashDoEmailDoHospede: string,
  maximoPendentes: number,
  agora: Date,
  /** Itens que precisam entrar na MESMA transação (ex.: marcar a entrada da fila como promovida). */
  itensExtras: ItemTransacao[] = [],
): Promise<ResultadoCriacao> {
  const expiraEm = reserva.expiraEm;
  if (expiraEm === undefined) throw new Error("uma reserva pendente precisa de expiraEm");

  const agoraIso = formatarInstanteIso(agora);
  const ttlDaOcupacao = ttlEmSegundos(new Date(expiraEm), 1);

  const itens: ItemTransacao[] = [
    {
      Put: {
        TableName: nomeTabela(),
        Item: {
          ...chaveReserva(reserva.reservaId),
          ...indiceReserva(reserva),
          ...reserva,
          ttl: ttlEmSegundos(new Date(expiraEm), DIAS_DE_RETENCAO),
        },
        ConditionExpression: "attribute_not_exists(PK)",
      },
    },
    ...reserva.noites.map(
      (data): ItemTransacao => ({
        Put: {
          TableName: nomeTabela(),
          Item: {
            ...chaveOcupacao(reserva.casaId, data),
            casaId: reserva.casaId,
            data,
            tipo: "RESERVA",
            refId: reserva.reservaId,
            pendente: true,
            expiraEm,
            ttl: ttlDaOcupacao,
          },
          ConditionExpression: "attribute_not_exists(PK) OR (pendente = :verdadeiro AND expiraEm < :agora)",
          ExpressionAttributeValues: { ":verdadeiro": true, ":agora": agoraIso },
        },
      }),
    ),
    ...itensExtras,
    // A promoção da fila não é procura nova: ela já foi contada quando a pessoa entrou na fila.
    ...(reserva.origem === "SITE" || reserva.origem === "WHATSAPP"
      ? [
          registroDeProcura({
            casaId: reserva.casaId,
            checkin: reserva.checkin,
            checkout: reserva.checkout,
            tipo: "RESERVA",
            origem: reserva.origem,
            criadoEm: agoraIso,
          }),
        ]
      : []),
    {
      Update: {
        TableName: nomeTabela(),
        Key: chaveAntiabuso(hashDoEmailDoHospede),
        UpdateExpression: "ADD pendentes :um SET ultimaEm = :agora, ate = :ate, #ttl = :ttl",
        ConditionExpression: "attribute_not_exists(pendentes) OR pendentes < :maximo",
        ExpressionAttributeNames: { "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":um": 1,
          ":maximo": maximoPendentes,
          // Até quando as pendências deste e-mail podem estar valendo: passado isso, o contador zera.
          ":ate": expiraEm,
          ":agora": agoraIso,
          ":ttl": ttlEmSegundos(agora, DIAS_DO_CONTADOR_ANTIABUSO),
        },
      },
    },
  ];

  try {
    await documentoDb.send(new TransactWriteCommand({ TransactItems: itens }));
    return "OK";
  } catch (erro) {
    if (!(erro instanceof TransactionCanceledException)) throw erro;
    return classificarFalhaDaCriacao(erro, itens.length - 1);
  }
}

/**
 * O motivo vem por item, na ordem em que foram enviados. O contador é o último: se ele
 * falhou, o e-mail já tem pendentes demais (E4); se foi uma noite, as datas foram tomadas
 * (E2); se só houve conflito entre transações, vale tentar de novo.
 */
function classificarFalhaDaCriacao(erro: TransactionCanceledException, indiceDoContador: number): ResultadoCriacao {
  const motivos = erro.CancellationReasons ?? [];
  if (motivos[indiceDoContador]?.Code === "ConditionalCheckFailed") return "LIMITE_ATINGIDO";
  if (motivos.some((motivo, indice) => indice !== indiceDoContador && motivo.Code === "ConditionalCheckFailed")) {
    return "DATAS_INDISPONIVEIS";
  }
  if (ehConflitoDeTransacao(erro)) return "CONFLITO_TRANSACAO";
  throw erro;
}

/**
 * Sem um job que marque as pendências vencidas como `EXPIRADA`, o contador de um e-mail com
 * três pedidos que ninguém confirmou ficaria cheio por dias. O contador guarda `ate` (até
 * quando as pendências valem); passado esse instante, todas já venceram e ele é apagado.
 * `true` se zerou (vale tentar a criação de novo).
 */
export async function zerarContadorVencido(hashDoEmailDoHospede: string, agora: Date): Promise<boolean> {
  try {
    await documentoDb.send(
      new DeleteCommand({
        TableName: nomeTabela(),
        Key: chaveAntiabuso(hashDoEmailDoHospede),
        // Só o campo de reservas: a contagem da fila (`fila`) segue valendo, por isso o item
        // só é apagado se não houver entradas da fila nele.
        ConditionExpression: "ate < :agora AND (attribute_not_exists(fila) OR fila = :zero)",
        ExpressionAttributeValues: { ":agora": formatarInstanteIso(agora), ":zero": 0 },
      }),
    );
    return true;
  } catch (erro) {
    if ((erro as { name?: string }).name === "ConditionalCheckFailedException") return false;
    throw erro;
  }
}

export async function obterReserva(reservaId: string): Promise<Reserva | undefined> {
  const resultado = await documentoDb.send(
    new GetCommand({ TableName: nomeTabela(), Key: chaveReserva(reservaId) }),
  );
  return resultado.Item === undefined ? undefined : (resultado.Item as unknown as Reserva);
}

// ---------------------------------------------------------------------------
// Liberar noites: recusar, expirar, cancelar (UC-P06, UC-A08, cron)
// ---------------------------------------------------------------------------

export type EstadoDeLiberacao = Extract<StatusReserva, "RECUSADA" | "EXPIRADA" | "CANCELADA">;

export interface PedidoDeLiberacao {
  para: EstadoDeLiberacao;
  /** `HOSPEDE`, `SISTEMA` ou o `sub` do admin. */
  por: string;
  motivo?: string;
  /** Campos extras a gravar na reserva (`canceladaEm`, `canceladoPor`, `motivoInterno`...). */
  extras?: Record<string, unknown>;
  /**
   * Restringe de quais estados quem pede pode partir, além da máquina de estados. O hóspede
   * só cancela `SOLICITADA` (UC-P06, RN1); o admin cancela também `CONFIRMADA`.
   */
  apenasDe?: readonly StatusReserva[];
  /** Se `true`, a reserva some do banco em 90 dias (pedido que nunca virou reserva firme). */
  expirarDoBanco: boolean;
}

export type ResultadoDaLiberacao =
  | { resultado: "OK"; reserva: Reserva; noitesLiberadas: string[] }
  /** Já estava no estado pedido: idempotente, sem erro (RN5). */
  | { resultado: "JA_ESTAVA"; reserva: Reserva }
  | { resultado: "NAO_ENCONTRADA" }
  | { resultado: "TRANSICAO_INVALIDA"; reserva: Reserva };

const TENTATIVAS_DE_LIBERACAO = 3;

/**
 * Muda o estado e apaga **só** as noites que ainda pertencem a esta reserva, numa
 * transação. Filtrar as noites antes é o que impede uma noite que já mudou de dono de
 * derrubar a transação inteira e deixar a reserva presa em `SOLICITADA` para sempre.
 *
 * Se mesmo assim a noite mudar de dono entre a leitura e a escrita, a condição falha e a
 * liberação é repetida, relendo (até 3 vezes). Depois disso sobe `ErroHttp 409`:
 * situação rara que exige olho humano.
 */
export async function liberarReserva(
  reservaId: string,
  pedido: PedidoDeLiberacao,
  agora: Date,
): Promise<ResultadoDaLiberacao> {
  const origens = origensPermitidas(pedido.para).filter(
    (origem) => pedido.apenasDe === undefined || pedido.apenasDe.includes(origem),
  );

  for (let tentativa = 1; tentativa <= TENTATIVAS_DE_LIBERACAO; tentativa += 1) {
    const reserva = await obterReserva(reservaId);
    if (reserva === undefined) return { resultado: "NAO_ENCONTRADA" };
    if (reserva.status === pedido.para) return { resultado: "JA_ESTAVA", reserva };
    if (!origens.includes(reserva.status)) return { resultado: "TRANSICAO_INVALIDA", reserva };

    const ultimaNoite = reserva.noites.at(-1) ?? reserva.checkin;
    const ocupacoes = await consultarOcupacoesDetalhadas(reserva.casaId, reserva.checkin, ultimaNoite);
    const proprias = ocupacoes
      .filter((ocupacao) => ocupacao.tipo === "RESERVA" && ocupacao.refId === reservaId)
      .map((ocupacao) => ocupacao.data);

    const agoraIso = formatarInstanteIso(agora);
    const entrada: EntradaDoHistorico = {
      de: reserva.status,
      para: pedido.para,
      em: agoraIso,
      por: pedido.por,
      ...(pedido.motivo === undefined ? {} : { motivo: pedido.motivo }),
    };

    const extras = Object.entries(pedido.extras ?? {});
    const nomesDosExtras = Object.fromEntries(extras.map(([nome], i) => [`#x${String(i)}`, nome]));
    const valoresDosExtras = Object.fromEntries(extras.map(([, valor], i) => [`:x${String(i)}`, valor]));
    const atribuicoesDosExtras = extras.map((_, i) => `#x${String(i)} = :x${String(i)}`);

    const sets = [
      "#status = :para",
      "atualizadoEm = :agora",
      "historico = list_append(if_not_exists(historico, :vazio), :entrada)",
      ...(pedido.expirarDoBanco ? ["#ttl = :ttl"] : []),
      ...atribuicoesDosExtras,
    ];
    const remove = ["expiraEm", ...(pedido.expirarDoBanco ? [] : ["#ttl"])];

    const itens: ItemTransacao[] = [
      {
        Update: {
          TableName: nomeTabela(),
          Key: chaveReserva(reservaId),
          UpdateExpression: `SET ${sets.join(", ")} REMOVE ${remove.join(", ")}`,
          ConditionExpression: `#status IN (${origens.map((_, i) => `:o${String(i)}`).join(", ")})`,
          ExpressionAttributeNames: { "#status": "status", "#ttl": "ttl", ...nomesDosExtras },
          ExpressionAttributeValues: {
            ":para": pedido.para,
            ":agora": agoraIso,
            ":vazio": [],
            ":entrada": [entrada],
            ...(pedido.expirarDoBanco ? { ":ttl": ttlEmSegundos(agora, DIAS_DE_RETENCAO) } : {}),
            ...Object.fromEntries(origens.map((origem, i) => [`:o${String(i)}`, origem])),
            ...valoresDosExtras,
          },
        },
      },
      ...proprias.map(
        (data): ItemTransacao => ({
          Delete: {
            TableName: nomeTabela(),
            Key: chaveOcupacao(reserva.casaId, data),
            ConditionExpression: "refId = :reservaId",
            ExpressionAttributeValues: { ":reservaId": reservaId },
          },
        }),
      ),
    ];

    try {
      await documentoDb.send(new TransactWriteCommand({ TransactItems: itens }));
    } catch (erro) {
      if (ehConflitoDeTransacao(erro)) continue;
      throw erro;
    }

    const atualizada = await obterReserva(reservaId);
    if (reserva.status === "SOLICITADA") await decrementarPendentes(reserva.hospede.email, agora);
    return { resultado: "OK", reserva: atualizada ?? reserva, noitesLiberadas: proprias };
  }

  throw new ErroHttp(409, "CONFLITO_TRANSACAO", "A reserva foi alterada ao mesmo tempo. Tente novamente.");
}

/**
 * Libera uma unidade do contador antiabuso do e-mail. Fora da transação e sem falhar a
 * operação principal: o contador é aproximado de propósito (modelo de dados, seção 8), e o
 * `ttl` de 7 dias o conserta se um decremento se perder.
 */
export async function decrementarPendentes(email: string, agora: Date): Promise<void> {
  const { hashDoEmail } = await import("./token");
  try {
    await documentoDb.send(
      new UpdateCommand({
        TableName: nomeTabela(),
        Key: chaveAntiabuso(hashDoEmail(email)),
        UpdateExpression: "ADD pendentes :menosUm SET ultimaEm = :agora",
        ConditionExpression: "attribute_exists(pendentes) AND pendentes > :zero",
        ExpressionAttributeValues: { ":menosUm": -1, ":zero": 0, ":agora": formatarInstanteIso(agora) },
      }),
    );
  } catch (erro) {
    // Sem contador (já expirou) ou já em zero: nada a decrementar.
    if ((erro as { name?: string }).name !== "ConditionalCheckFailedException") throw erro;
  }
}

// ---------------------------------------------------------------------------
// Backoffice: confirmar, estender prazo, listar (UC-A06, UC-A07, UC-A09)
// ---------------------------------------------------------------------------

/**
 * Depois de descartar "o estado mudou", uma condição que falhou numa noite quer dizer que
 * `refId` já não é desta reserva: outra pessoa ficou com a noite (UC-A07, E3). Já uma
 * `TransactionConflict` é só outra escrita no mesmo instante, e tentar de novo resolve.
 */
function alguemTomouUmaNoite(erro: TransactionCanceledException): boolean {
  return (erro.CancellationReasons ?? []).some((motivo) => motivo.Code === "ConditionalCheckFailed");
}

export type ResultadoDaConfirmacao =
  | { resultado: "OK"; reserva: Reserva }
  | { resultado: "NAO_ENCONTRADA" }
  | { resultado: "TRANSICAO_INVALIDA"; reserva: Reserva }
  /** Alguma noite já é de outra reserva (E3): confirmar roubaria a noite dela. */
  | { resultado: "DATAS_INDISPONIVEIS"; reserva: Reserva };

/**
 * `SOLICITADA → CONFIRMADA` numa transação (UC-A07, RN1–RN5): a reserva muda de estado e
 * cada noite perde `pendente`/`expiraEm`/`ttl`, ficando firme. A condição `refId` em cada
 * noite é o que impede confirmar uma solicitação cujas noites já foram tomadas por outra.
 */
export async function confirmarReserva(
  reservaId: string,
  entrada: { por: string; valores: Reserva["valores"]; observacaoInterna?: string },
  agora: Date,
): Promise<ResultadoDaConfirmacao> {
  const reserva = await obterReserva(reservaId);
  if (reserva === undefined) return { resultado: "NAO_ENCONTRADA" };
  if (reserva.status !== "SOLICITADA") return { resultado: "TRANSICAO_INVALIDA", reserva };

  const agoraIso = formatarInstanteIso(agora);
  const historico: EntradaDoHistorico = { de: "SOLICITADA", para: "CONFIRMADA", em: agoraIso, por: entrada.por };

  const itens: ItemTransacao[] = [
    {
      Update: {
        TableName: nomeTabela(),
        Key: chaveReserva(reservaId),
        UpdateExpression:
          "SET #status = :confirmada, confirmadaEm = :agora, confirmadaPor = :por, atualizadoEm = :agora, valores = :valores, historico = list_append(historico, :entrada)" +
          (entrada.observacaoInterna === undefined ? "" : ", motivoInterno = :obs") +
          " REMOVE expiraEm, #ttl",
        ConditionExpression: "#status = :solicitada",
        ExpressionAttributeNames: { "#status": "status", "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":confirmada": "CONFIRMADA",
          ":solicitada": "SOLICITADA",
          ":agora": agoraIso,
          ":por": entrada.por,
          ":valores": entrada.valores,
          ":entrada": [historico],
          ...(entrada.observacaoInterna === undefined ? {} : { ":obs": entrada.observacaoInterna }),
        },
      },
    },
    ...reserva.noites.map(
      (data): ItemTransacao => ({
        Update: {
          TableName: nomeTabela(),
          Key: chaveOcupacao(reserva.casaId, data),
          UpdateExpression: "SET pendente = :falso REMOVE expiraEm, #ttl",
          ConditionExpression: "refId = :reservaId",
          ExpressionAttributeNames: { "#ttl": "ttl" },
          ExpressionAttributeValues: { ":falso": false, ":reservaId": reservaId },
        },
      }),
    ),
  ];

  try {
    await documentoDb.send(new TransactWriteCommand({ TransactItems: itens }));
  } catch (erro) {
    if (erro instanceof TransactionCanceledException) {
      const atual = (await obterReserva(reservaId)) ?? reserva;
      // O estado mudou entre a leitura e a escrita (outro clique, outro processo)?
      if (atual.status !== "SOLICITADA") return { resultado: "TRANSICAO_INVALIDA", reserva: atual };
      if (alguemTomouUmaNoite(erro)) return { resultado: "DATAS_INDISPONIVEIS", reserva: atual };
      throw new ErroHttp(409, "CONFLITO_TRANSACAO", "A reserva foi alterada ao mesmo tempo. Tente novamente.");
    }
    throw erro;
  }

  await decrementarPendentes(reserva.hospede.email, agora);
  return { resultado: "OK", reserva: (await obterReserva(reservaId)) ?? reserva };
}

export type ResultadoDaExtensao =
  | { resultado: "OK"; reserva: Reserva }
  | { resultado: "NAO_ENCONTRADA" }
  | { resultado: "TRANSICAO_INVALIDA"; reserva: Reserva }
  | { resultado: "DATAS_INDISPONIVEIS"; reserva: Reserva };

/**
 * Empurra `expiraEm` da reserva e de cada noite para `novoPrazo` (UC-A09). A condição
 * `refId` em cada noite impede estender o prazo de uma solicitação cujas noites já foram
 * tomadas depois de vencer.
 */
export async function estenderPrazoDaReserva(
  reservaId: string,
  novoPrazo: Date,
  por: string,
  agora: Date,
): Promise<ResultadoDaExtensao> {
  const reserva = await obterReserva(reservaId);
  if (reserva === undefined) return { resultado: "NAO_ENCONTRADA" };
  if (reserva.status !== "SOLICITADA") return { resultado: "TRANSICAO_INVALIDA", reserva };

  const novoPrazoIso = formatarInstanteIso(novoPrazo);
  const historico: EntradaDoHistorico = {
    de: "SOLICITADA",
    para: "SOLICITADA",
    em: formatarInstanteIso(agora),
    por,
    motivo: `Prazo estendido até ${novoPrazoIso}`,
  };

  const itens: ItemTransacao[] = [
    {
      Update: {
        TableName: nomeTabela(),
        Key: chaveReserva(reservaId),
        UpdateExpression: "SET expiraEm = :prazo, #ttl = :ttl, atualizadoEm = :agora, historico = list_append(historico, :entrada)",
        ConditionExpression: "#status = :solicitada",
        ExpressionAttributeNames: { "#status": "status", "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":prazo": novoPrazoIso,
          ":ttl": ttlEmSegundos(novoPrazo, DIAS_DE_RETENCAO),
          ":agora": formatarInstanteIso(agora),
          ":solicitada": "SOLICITADA",
          ":entrada": [historico],
        },
      },
    },
    ...reserva.noites.map(
      (data): ItemTransacao => ({
        Update: {
          TableName: nomeTabela(),
          Key: chaveOcupacao(reserva.casaId, data),
          UpdateExpression: "SET expiraEm = :prazo, #ttl = :ttl",
          ConditionExpression: "refId = :reservaId",
          ExpressionAttributeNames: { "#ttl": "ttl" },
          ExpressionAttributeValues: { ":prazo": novoPrazoIso, ":ttl": ttlEmSegundos(novoPrazo, 1), ":reservaId": reservaId },
        },
      }),
    ),
  ];

  try {
    await documentoDb.send(new TransactWriteCommand({ TransactItems: itens }));
  } catch (erro) {
    if (erro instanceof TransactionCanceledException) {
      const atual = (await obterReserva(reservaId)) ?? reserva;
      if (atual.status !== "SOLICITADA") return { resultado: "TRANSICAO_INVALIDA", reserva: atual };
      if (alguemTomouUmaNoite(erro)) return { resultado: "DATAS_INDISPONIVEIS", reserva: atual };
      throw new ErroHttp(409, "CONFLITO_TRANSACAO", "A reserva foi alterada ao mesmo tempo. Tente novamente.");
    }
    throw erro;
  }
  return { resultado: "OK", reserva: (await obterReserva(reservaId)) ?? reserva };
}

/**
 * Todas as reservas, por data de check-in, pelo GSI1 (`GSI1PK = RESERVA`): nunca `Scan`.
 * O volume de uma fazenda é pequeno e o `ttl` apaga o histórico antigo, então o filtro de
 * estado, casa e busca por texto é aplicado aqui, depois da leitura.
 */
export async function listarReservas(filtro: { de?: string; ate?: string }): Promise<Reserva[]> {
  const itens: Reserva[] = [];
  let chave: Record<string, unknown> | undefined;
  do {
    const pagina = await documentoDb.send(
      new QueryCommand({
        TableName: nomeTabela(),
        IndexName: "GSI1",
        KeyConditionExpression:
          filtro.de !== undefined && filtro.ate !== undefined
            ? "GSI1PK = :pk AND GSI1SK BETWEEN :de AND :ate"
            : filtro.de !== undefined
              ? "GSI1PK = :pk AND GSI1SK >= :de"
              : filtro.ate !== undefined
                ? "GSI1PK = :pk AND GSI1SK <= :ate"
                : "GSI1PK = :pk",
        ExpressionAttributeValues: {
          ":pk": "RESERVA",
          ...(filtro.de === undefined ? {} : { ":de": `${filtro.de}#` }),
          // `~` é maior que qualquer caractere de um ULID: pega todas as reservas do último dia.
          ...(filtro.ate === undefined ? {} : { ":ate": `${filtro.ate}#~` }),
        },
        ExclusiveStartKey: chave,
      }),
    );
    itens.push(...((pagina.Items ?? []) as unknown as Reserva[]));
    chave = pagina.LastEvaluatedKey;
  } while (chave !== undefined);
  return itens;
}
