/**
 * Rotas públicas de solicitação de reserva (UC-P04, UC-P06, UC-P07). Não é ponto de
 * entrada de Lambda: `api-publica.ts` roteia para cá.
 *
 * - `POST /api/solicitacoes`                  cria a pré-reserva (canal SITE ou WHATSAPP)
 * - `GET  /api/solicitacoes/{id}?t=`          consulta pelo token
 * - `POST /api/solicitacoes/{id}/cancelar?t=` o hóspede desiste
 *
 * Nada aqui loga nome, e-mail ou telefone, e a resposta de erro nunca revela se um id
 * existe quando o token não confere (sempre `404`, igual).
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { ulid } from "ulid";

import {
  codigoDaReserva,
  dividirNoitesDaEstadia,
  ehUlid,
  formatarInstanteIso,
  hojeEmSaoPaulo,
  mensagemDeCasa,
  montarUrlWhatsApp,
  noitesDe,
  solicitacaoEntradaSchema,
  TEMPO_MINIMO_FORMULARIO_MS,
  tokenDeAcessoSchema,
} from "@recanto/shared";

import { calcularCotacao, ehErroCotacao } from "../domain/precos";
import { calcularExpiraEm, type Reserva } from "../domain/reservas";
import { consultarOcupacoes, obterResumoCasa, obterConfigGeral, obterConfigPrecos } from "../lib/db";
import { respostaErro, respostaJson, lerCorpoJson } from "../lib/http";
import { promoverFilaDaCasa } from "../lib/fila";
import { criarReservaPendente, zerarContadorVencido, liberarReserva, obterReserva } from "../lib/reservas";
import { gerarToken, hashDoEmail, hashDoToken, tokenConfere } from "../lib/token";

/** O corpo tem poucos campos curtos; 4 KB cobre a observação de 1.000 caracteres com folga. */
const TAMANHO_MAX_CORPO_SOLICITACAO_BYTES = 4 * 1024;
const TENTATIVAS_DE_CRIACAO = 3;

export const ROTA_SOLICITACAO = /^\/api\/solicitacoes\/([^/]+)$/;
export const ROTA_SOLICITACAO_CANCELAR = /^\/api\/solicitacoes\/([^/]+)\/cancelar$/;

function naoEncontrada(): APIGatewayProxyStructuredResultV2 {
  return respostaErro(404, "NAO_ENCONTRADO", "Não encontramos esta solicitação.");
}

/** Detalhes de um erro de validação: só os nomes dos campos, nunca o valor digitado. */
function camposInvalidos(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const campos: Record<string, string> = {};
  for (const issue of issues) campos[issue.path.map(String).join(".") || "corpo"] ??= issue.message;
  return campos;
}

/** `POST /api/solicitacoes`. */
export async function criarSolicitacaoHandler(
  evento: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento, TAMANHO_MAX_CORPO_SOLICITACAO_BYTES);
  if ("resposta" in corpo) return corpo.resposta;

  const validado = solicitacaoEntradaSchema.safeParse(corpo.dados);
  if (!validado.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Confira os dados informados.", {
      campos: camposInvalidos(validado.error.issues),
    });
  }
  const entrada = validado.data;

  // Antirrobô: honeypot preenchido ou formulário enviado rápido demais. Responde como se
  // tivesse dado certo (sem criar nada) para o robô não saber que foi detectado.
  if ((entrada._hp ?? "") !== "" || (entrada._t !== undefined && entrada._t < TEMPO_MINIMO_FORMULARIO_MS)) {
    return respostaJson(201, { reservaId: ulid(), status: "SOLICITADA" });
  }

  const casa = await obterResumoCasa(entrada.casaId);
  if (casa === undefined || casa.status !== "ATIVA") {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  const [configPrecos, configGeral] = await Promise.all([obterConfigPrecos(entrada.casaId), obterConfigGeral()]);
  if (configPrecos === undefined) return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");

  const agora = new Date();
  // A cotação é SEMPRE recalculada aqui: nenhum valor vindo do navegador é aceito.
  const cotacao = calcularCotacao(configPrecos, {
    checkin: entrada.checkin,
    checkout: entrada.checkout,
    hospedes: entrada.hospedes,
    hoje: hojeEmSaoPaulo(agora),
    configGeral,
  });
  if (ehErroCotacao(cotacao)) return respostaErro(422, cotacao.erro, cotacao.mensagem, cotacao.detalhes);

  const expiraEm = calcularExpiraEm({
    agora,
    prazoHoras: configGeral.prazoSolicitacaoHoras,
    checkin: entrada.checkin,
    horarioCheckin: configGeral.horarioCheckin,
  });
  if (expiraEm === undefined) {
    return respostaErro(
      422,
      "PRAZO_INDISPONIVEL",
      "Faltam poucas horas para o check-in. Fale diretamente com o proprietário.",
    );
  }

  const token = gerarToken();
  const reserva: Reserva = {
    reservaId: ulid(),
    casaId: entrada.casaId,
    casaNome: casa.nome,
    status: "SOLICITADA",
    origem: entrada.canal,
    checkin: entrada.checkin,
    checkout: entrada.checkout,
    noites: noitesDe(entrada.checkin, entrada.checkout),
    hospedes: entrada.hospedes,
    hospede: { nome: entrada.nome, email: entrada.email, telefone: entrada.telefone },
    ...(entrada.observacao === undefined || entrada.observacao === "" ? {} : { observacaoHospede: entrada.observacao }),
    valores: cotacao,
    pagamento: { situacao: "NAO_REGISTRADO" },
    tokenAcessoHash: hashDoToken(token),
    expiraEm: formatarInstanteIso(expiraEm),
    historico: [{ de: null, para: "SOLICITADA", em: formatarInstanteIso(agora), por: "HOSPEDE" }],
    emailsEnviados: [],
    criadoEm: formatarInstanteIso(agora),
    atualizadoEm: formatarInstanteIso(agora),
  };

  for (let tentativa = 1; tentativa <= TENTATIVAS_DE_CRIACAO; tentativa += 1) {
    const resultado = await criarReservaPendente(
      reserva,
      hashDoEmail(entrada.email),
      configGeral.maxSolicitacoesPendentesPorEmail,
      agora,
    );

    if (resultado === "OK") {
      const whatsappUrl =
        entrada.canal === "WHATSAPP"
          ? montarUrlWhatsApp(
              configGeral.whatsapp,
              mensagemDeCasa({
                nomeDaCasa: casa.nome,
                checkin: entrada.checkin,
                checkout: entrada.checkout,
                hospedes: entrada.hospedes,
                reservaId: reserva.reservaId,
              }),
            )
          : undefined;

      return respostaJson(201, {
        reservaId: reserva.reservaId,
        codigo: codigoDaReserva(reserva.reservaId),
        status: reserva.status,
        expiraEm: reserva.expiraEm,
        valores: cotacao,
        // O token só volta aqui, uma vez: o servidor guarda apenas o hash.
        token,
        ...(whatsappUrl === undefined ? {} : { whatsappUrl }),
      });
    }

    if (resultado === "LIMITE_ATINGIDO") {
      // Se todas as pendências deste e-mail já venceram, o contador está velho: zera e tenta de novo.
      if (await zerarContadorVencido(hashDoEmail(entrada.email), agora)) continue;
      return respostaErro(
        429,
        "LIMITE_DE_SOLICITACOES",
        "Você já tem solicitações pendentes demais. Aguarde a resposta do proprietário ou cancele uma.",
      );
    }
    if (resultado === "DATAS_INDISPONIVEIS") return respostaDatasIndisponiveis(entrada, agora);
    // CONFLITO_TRANSACAO: outra escrita concorrente; tenta de novo.
  }

  return respostaErro(409, "CONFLITO_TRANSACAO", "Muitas pessoas tentaram ao mesmo tempo. Tente novamente.");
}

/**
 * As noites foram tomadas entre a tela e o envio. A resposta diz quais estão só
 * "reservadas" (a tela oferece a fila) e quais estão "ocupadas" (não há o que fazer).
 */
async function respostaDatasIndisponiveis(
  entrada: { casaId: string; checkin: string; checkout: string },
  agora: Date,
): Promise<APIGatewayProxyStructuredResultV2> {
  const itens = await consultarOcupacoes(entrada.casaId, entrada.checkin, entrada.checkout);
  const divisao = dividirNoitesDaEstadia(
    itens.map((item) => ({ data: item.SK.slice("NOITE#".length), pendente: item.pendente, expiraEm: item.expiraEm })),
    agora,
    entrada.checkin,
    entrada.checkout,
  );
  return respostaErro(409, "DATAS_INDISPONIVEIS", "Estas datas não estão mais disponíveis.", {
    noitesReservadas: divisao.reservadas,
    noitesOcupadas: divisao.ocupadas,
    podeEntrarNaFila: divisao.ocupadas.length === 0 && divisao.reservadas.length > 0,
  });
}

/** Valida id e token da URL e devolve a reserva, ou a resposta `404` única para qualquer falha. */
async function reservaDoToken(
  id: string,
  evento: APIGatewayProxyEventV2,
): Promise<Reserva | APIGatewayProxyStructuredResultV2> {
  const token = evento.queryStringParameters?.t;
  if (!ehUlid(id) || token === undefined || !tokenDeAcessoSchema.safeParse(token).success) return naoEncontrada();

  const reserva = await obterReserva(id);
  // Mesmo `404` para "não existe" e "token errado": a resposta não revela qual dos dois.
  if (reserva === undefined || !tokenConfere(token, reserva.tokenAcessoHash)) return naoEncontrada();
  return reserva;
}

function ehResposta(valor: Reserva | APIGatewayProxyStructuredResultV2): valor is APIGatewayProxyStructuredResultV2 {
  return "statusCode" in valor;
}

/** O que o hóspede vê da própria reserva: nunca o hash do token, o histórico interno nem o motivo interno. */
function projetarParaHospede(reserva: Reserva) {
  return {
    reservaId: reserva.reservaId,
    codigo: codigoDaReserva(reserva.reservaId),
    status: reserva.status,
    casaNome: reserva.casaNome,
    checkin: reserva.checkin,
    checkout: reserva.checkout,
    hospedes: reserva.hospedes,
    valores: reserva.valores,
    ...(reserva.expiraEm === undefined ? {} : { expiraEm: reserva.expiraEm }),
  };
}

/**
 * Promover a fila é consequência do cancelamento, não parte dele: se falhar, o hóspede que
 * cancelou não pode ver erro — a próxima visita à fila promove de novo.
 */
async function promoverFilaSemFalhar(casaId: string): Promise<void> {
  try {
    await promoverFilaDaCasa(casaId, new Date());
  } catch {
    // Sem logger no projeto ainda (lib/log.ts não existe). A fila continua intacta e é
    // promovida na próxima visita de quem aguarda ou na próxima liberação de datas.
  }
}

/** `GET /api/solicitacoes/{id}?t=`. */
export async function obterSolicitacaoHandler(
  id: string,
  evento: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const reserva = await reservaDoToken(id, evento);
  if (ehResposta(reserva)) return reserva;

  // Uma pendência vencida ainda não processada pelo cron já é, para quem olha, expirada (A4).
  const vencida = reserva.status === "SOLICITADA" && reserva.expiraEm !== undefined && new Date(reserva.expiraEm) <= new Date();
  const visivel = vencida ? { ...reserva, status: "EXPIRADA" as const, expiraEm: undefined } : reserva;
  return respostaJson(200, projetarParaHospede(visivel), { "cache-control": "no-store" });
}

/** `POST /api/solicitacoes/{id}/cancelar?t=`. */
export async function cancelarSolicitacaoHandler(
  id: string,
  evento: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const reserva = await reservaDoToken(id, evento);
  if (ehResposta(reserva)) return reserva;

  const resultado = await liberarReserva(
    reserva.reservaId,
    { para: "CANCELADA", por: "HOSPEDE", apenasDe: ["SOLICITADA"], expirarDoBanco: true, extras: { canceladaEm: formatarInstanteIso(new Date()), canceladoPor: "HOSPEDE" } },
    new Date(),
  );

  switch (resultado.resultado) {
    case "OK":
      await promoverFilaSemFalhar(resultado.reserva.casaId);
      return respostaJson(200, projetarParaHospede(resultado.reserva), { "cache-control": "no-store" });
    case "JA_ESTAVA": // RN5: idempotente
      return respostaJson(200, projetarParaHospede(resultado.reserva), { "cache-control": "no-store" });
    case "NAO_ENCONTRADA":
      return naoEncontrada();
    case "TRANSICAO_INVALIDA":
      return respostaErro(
        409,
        "TRANSICAO_INVALIDA",
        resultado.reserva.status === "CONFIRMADA"
          ? "Esta reserva já foi confirmada. Para cancelar, fale com o proprietário."
          : "Esta solicitação não pode mais ser cancelada.",
        { status: resultado.reserva.status },
      );
  }
}
