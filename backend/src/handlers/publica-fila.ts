/**
 * Rotas públicas da fila de espera (UC-P09). `api-publica.ts` roteia para cá.
 *
 * - `POST /api/fila`                  entra na fila de datas já reservadas por outra pessoa
 * - `GET  /api/fila/{id}?t=`          acompanha; se as datas liberaram, a promoção acontece aqui
 * - `POST /api/fila/{id}/cancelar?t=` sai da fila
 *
 * Sem e-mail nesta fase: quem entra acompanha pela página, que é onde a promoção aparece.
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { ulid } from "ulid";

import {
  TEMPO_MINIMO_FORMULARIO_MS,
  calcularCotacao,
  codigoDaReserva,
  dividirNoitesDaEstadia,
  ehErroCotacao,
  ehUlid,
  filaEntradaSchema,
  formatarInstanteIso,
  hojeEmSaoPaulo,
  noitesDe,
  tokenDeAcessoSchema,
} from "@recanto/shared";

import {
  MAX_ENTRADAS_POR_CASA,
  MAX_ENTRADAS_POR_EMAIL,
  calcularValidadeDaEntrada,
  situacaoDasNoites,
  type EntradaDaFila,
} from "../domain/fila";
import { consultarOcupacoes, obterConfigGeral, obterConfigPrecos, obterResumoCasa } from "../lib/db";
import { encerrarEntrada, entrarNaFila, obterEntradaDaFila, promoverFilaDaCasa, urlWhatsAppDaPromocao } from "../lib/fila";
import { lerCorpoJson, respostaErro, respostaJson } from "../lib/http";
import { gerarToken, hashDoToken, tokenConfere } from "../lib/token";

export const ROTA_FILA = /^\/api\/fila\/([^/]+)$/;
export const ROTA_FILA_CANCELAR = /^\/api\/fila\/([^/]+)\/cancelar$/;

const TAMANHO_MAX_CORPO_FILA_BYTES = 2 * 1024;

const naoEncontrada = () => respostaErro(404, "NAO_ENCONTRADO", "Não encontramos esta entrada na fila.");

export async function entrarNaFilaHandler(evento: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento, TAMANHO_MAX_CORPO_FILA_BYTES);
  if ("resposta" in corpo) return corpo.resposta;

  const validado = filaEntradaSchema.safeParse(corpo.dados);
  if (!validado.success) {
    const campos: Record<string, string> = {};
    for (const issue of validado.error.issues) campos[issue.path.map(String).join(".") || "corpo"] ??= issue.message;
    return respostaErro(400, "ENTRADA_INVALIDA", "Confira os dados informados.", { campos });
  }
  const entrada = validado.data;

  if ((entrada._hp ?? "") !== "" || (entrada._t !== undefined && entrada._t < TEMPO_MINIMO_FORMULARIO_MS)) {
    return respostaJson(201, { esperaId: ulid(), status: "AGUARDANDO" });
  }

  const casa = await obterResumoCasa(entrada.casaId);
  if (casa === undefined || casa.status !== "ATIVA") return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");

  const [configPrecos, configGeral] = await Promise.all([obterConfigPrecos(entrada.casaId), obterConfigGeral()]);
  if (configPrecos === undefined) return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");

  const agora = new Date();
  const cotacao = calcularCotacao(configPrecos, {
    checkin: entrada.checkin,
    checkout: entrada.checkout,
    hospedes: entrada.hospedes,
    hoje: hojeEmSaoPaulo(agora),
    configGeral,
  });
  if (ehErroCotacao(cotacao)) return respostaErro(422, cotacao.erro, cotacao.mensagem, cotacao.detalhes);

  const ocupacoes = await consultarOcupacoes(entrada.casaId, entrada.checkin, entrada.checkout);
  const divisao = dividirNoitesDaEstadia(
    ocupacoes.map((o) => ({ data: o.SK.slice("NOITE#".length), pendente: o.pendente, expiraEm: o.expiraEm })),
    agora,
    entrada.checkin,
    entrada.checkout,
  );
  const situacao = situacaoDasNoites(divisao);
  if (situacao === "TEM_NOITE_OCUPADA") {
    return respostaErro(409, "DATAS_OCUPADAS", "Alguma dessas noites já está ocupada. Escolha outras datas.", {
      noitesOcupadas: divisao.ocupadas,
    });
  }
  if (situacao === "TUDO_LIVRE") {
    return respostaErro(409, "DATAS_LIVRES", "Estas datas estão livres: você pode reservar direto, sem fila.");
  }

  const validade = calcularValidadeDaEntrada(agora, entrada.checkin, configGeral.horarioCheckin);
  if (validade === undefined) {
    return respostaErro(422, "PRAZO_INDISPONIVEL", "Faltam poucas horas para o check-in. Fale diretamente com o proprietário.");
  }

  const token = gerarToken();
  const registro: EntradaDaFila = {
    esperaId: ulid(),
    casaId: entrada.casaId,
    casaNome: casa.nome,
    status: "AGUARDANDO",
    checkin: entrada.checkin,
    checkout: entrada.checkout,
    noites: noitesDe(entrada.checkin, entrada.checkout),
    hospedes: entrada.hospedes,
    hospede: { nome: entrada.nome, email: entrada.email, telefone: entrada.telefone },
    tokenAcessoHash: hashDoToken(token),
    expiraEm: formatarInstanteIso(validade),
    criadoEm: formatarInstanteIso(agora),
    atualizadoEm: formatarInstanteIso(agora),
  };

  const resultado = await entrarNaFila(registro, MAX_ENTRADAS_POR_EMAIL, MAX_ENTRADAS_POR_CASA, agora);
  if (resultado === "LIMITE_POR_EMAIL") {
    return respostaErro(429, "LIMITE_DA_FILA", "Você já está em filas demais. Saia de uma antes de entrar em outra.");
  }
  if (resultado === "FILA_CHEIA") {
    return respostaErro(409, "FILA_CHEIA", "A fila destas datas está cheia. Fale com o proprietário.");
  }

  return respostaJson(201, {
    esperaId: registro.esperaId,
    status: registro.status,
    checkin: registro.checkin,
    checkout: registro.checkout,
    expiraEm: registro.expiraEm,
    // O token só volta aqui, uma vez: o servidor guarda apenas o hash.
    token,
  });
}

async function entradaDoToken(id: string, evento: APIGatewayProxyEventV2): Promise<EntradaDaFila | APIGatewayProxyStructuredResultV2> {
  const token = evento.queryStringParameters?.t;
  if (!ehUlid(id) || token === undefined || !tokenDeAcessoSchema.safeParse(token).success) return naoEncontrada();
  const entrada = await obterEntradaDaFila(id);
  if (entrada === undefined || !tokenConfere(token, entrada.tokenAcessoHash)) return naoEncontrada();
  return entrada;
}

const ehResposta = (v: EntradaDaFila | APIGatewayProxyStructuredResultV2): v is APIGatewayProxyStructuredResultV2 => "statusCode" in v;

/** Posição na fila = quantas entradas aguardando chegaram antes da sua, mais um. */
async function posicaoNaFila(entrada: EntradaDaFila, fila: EntradaDaFila[]): Promise<number> {
  const chave = (e: EntradaDaFila) => `${e.criadoEm}#${e.esperaId}`;
  return fila.filter((outra) => chave(outra) < chave(entrada)).length + 1;
}

export async function obterEntradaHandler(id: string, evento: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  let entrada = await entradaDoToken(id, evento);
  if (ehResposta(entrada)) return entrada;

  const agora = new Date();
  if (entrada.status === "AGUARDANDO") {
    // As datas podem ter liberado desde a última visita: é aqui que a promoção acontece.
    await promoverFilaDaCasa(entrada.casaId, agora);
    const atual = await obterEntradaDaFila(entrada.esperaId);
    if (atual !== undefined) entrada = atual;
  }

  const base = {
    esperaId: entrada.esperaId,
    status: entrada.status,
    casaNome: entrada.casaNome,
    checkin: entrada.checkin,
    checkout: entrada.checkout,
    hospedes: entrada.hospedes,
    expiraEm: entrada.expiraEm,
  };

  if (entrada.status === "AGUARDANDO" && entrada.datasConfirmadasEm !== undefined) {
    // O admin confirmou estas datas para outra pessoa e ainda não encerrou a fila: sem posição a mostrar.
    return respostaJson(200, { ...base, datasConfirmadas: true }, { "cache-control": "no-store" });
  }

  if (entrada.status === "AGUARDANDO") {
    const { listarFilaDaCasa } = await import("../lib/fila");
    const posicao = await posicaoNaFila(entrada, await listarFilaDaCasa(entrada.casaId));
    return respostaJson(200, { ...base, posicao }, { "cache-control": "no-store" });
  }

  if (entrada.status === "PROMOVIDA" && entrada.reservaId !== undefined) {
    const configGeral = await obterConfigGeral();
    const whatsappUrl = urlWhatsAppDaPromocao(configGeral.whatsapp, entrada);
    return respostaJson(
      200,
      { ...base, reservaId: entrada.reservaId, codigo: codigoDaReserva(entrada.reservaId), ...(whatsappUrl === undefined ? {} : { whatsappUrl }) },
      { "cache-control": "no-store" },
    );
  }
  return respostaJson(200, base, { "cache-control": "no-store" });
}

export async function cancelarEntradaHandler(id: string, evento: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const entrada = await entradaDoToken(id, evento);
  if (ehResposta(entrada)) return entrada;

  if (entrada.status === "AGUARDANDO") await encerrarEntrada(entrada, "CANCELADA", new Date());
  const atual = (await obterEntradaDaFila(entrada.esperaId)) ?? entrada;

  if (atual.status === "CANCELADA") return respostaJson(200, { esperaId: atual.esperaId, status: atual.status }); // idempotente
  return respostaErro(409, "TRANSICAO_INVALIDA", "Esta entrada não está mais aguardando.", { status: atual.status });
}
