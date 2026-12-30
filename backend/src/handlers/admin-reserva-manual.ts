/**
 * Reserva manual (UC-A11): o admin registra uma locação fechada por fora. `api-admin.ts`
 * autentica e roteia para cá.
 *
 * - `POST /api/admin/reservas`        cria, já firme
 * - `PUT  /api/admin/reservas/{id}`   edita, inclusive as datas (casa não muda)
 *
 * Fase sem e-mail: nada é enviado ao hóspede.
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { ulid } from "ulid";

import {
  comValorCombinado,
  cotacaoDeTabela,
  edicaoDeReservaSchema,
  ehErroCotacao,
  ehUlid,
  formatarInstanteIso,
  hojeEmSaoPaulo,
  noitesDe,
  reservaManualSchema,
  statusDaReservaManual,
  type ReservaManual,
} from "@recanto/shared";

import { paraConflito } from "../domain/bloqueios";
import type { Cotacao } from "../domain/precos";
import type { Reserva } from "../domain/reservas";
import type { Identidade } from "../lib/auth";
import { consultarOcupacoesDetalhadas } from "../lib/bloqueios";
import { obterConfigPrecos, obterResumoCasa } from "../lib/db";
import { marcarFilaParaAvisar, promoverFilaDaCasa } from "../lib/fila";
import { lerCorpoJson, respostaErro, respostaJson } from "../lib/http";
import { criarReservaManual, regravarReserva, type ResultadoDaGravacao } from "../lib/reservaManual";
import { obterReserva } from "../lib/reservas";
import { gerarToken, hashDoToken } from "../lib/token";
import { projetarParaAdmin } from "./admin-reservas";

const naoEncontrada = () => respostaErro(404, "NAO_ENCONTRADO", "Reserva não encontrada.");

/** Forma, contato e envio de e-mail: o que se recusa antes de ler o banco. */
function validarCorpo<T>(
  evento: APIGatewayProxyEventV2,
  schema: { safeParse: (dados: unknown) => { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[] }[] } } },
): { dados: T } | { resposta: APIGatewayProxyStructuredResultV2 } {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo;

  if ((corpo.dados as { enviarEmail?: unknown } | null)?.enviarEmail === true) {
    return { resposta: respostaErro(422, "EMAIL_INDISPONIVEL", "O envio de e-mails ainda não está ativo.") };
  }
  const validado = schema.safeParse(corpo.dados);
  if (!validado.success) {
    return {
      resposta: respostaErro(400, "ENTRADA_INVALIDA", "Confira os dados informados.", {
        campos: validado.error.issues.map((i) => i.path.map(String).join(".")),
      }),
    };
  }
  const { hospede } = validado.data as ReservaManual;
  if (hospede.telefone === "" && hospede.email === "") {
    return { resposta: respostaErro(422, "CONTATO_OBRIGATORIO", "Informe pelo menos telefone ou e-mail.") };
  }
  return { dados: validado.data };
}

/** Os valores a gravar: a tabela e, se o admin informou outro valor, o combinado por cima. */
async function precificar(
  entrada: ReservaManual,
): Promise<{ valores: Cotacao; cotacaoTabela: Cotacao } | { resposta: APIGatewayProxyStructuredResultV2 }> {
  const config = await obterConfigPrecos(entrada.casaId);
  if (config === undefined) return { resposta: respostaErro(404, "NAO_ENCONTRADO", "Casa sem preços configurados.") };

  const tabela = cotacaoDeTabela(config, entrada);
  if (ehErroCotacao(tabela)) return { resposta: respostaErro(422, tabela.erro, tabela.mensagem, tabela.detalhes) };

  const combinado = entrada.totalCentavosCombinado;
  return { valores: combinado === undefined ? tabela : comValorCombinado(tabela, combinado), cotacaoTabela: tabela };
}

/** Os campos que vêm do formulário, iguais ao criar e ao editar. */
function camposDaEntrada(entrada: ReservaManual, precos: { valores: Cotacao; cotacaoTabela: Cotacao }) {
  return {
    checkin: entrada.checkin,
    checkout: entrada.checkout,
    noites: noitesDe(entrada.checkin, entrada.checkout),
    hospedes: entrada.hospedes,
    hospede: entrada.hospede,
    canal: entrada.canal,
    motivoInterno: entrada.observacaoInterna ?? "",
    ...precos,
  };
}

/** Diz o que ocupa as noites pedidas, para o admin decidir (E1). */
async function datasIndisponiveis(reserva: Reserva, agora: Date): Promise<APIGatewayProxyStructuredResultV2> {
  const ultima = reserva.noites.at(-1) ?? reserva.checkin;
  const ocupacoes = await consultarOcupacoesDetalhadas(reserva.casaId, reserva.checkin, ultima);
  const conflitos = ocupacoes
    .filter((o) => o.refId !== reserva.reservaId)
    .filter((o) => !(o.pendente === true && o.expiraEm !== undefined && new Date(o.expiraEm) <= agora))
    .map(paraConflito);
  return respostaErro(409, "DATAS_INDISPONIVEIS", "Parte destas datas já está ocupada.", { conflitos });
}

async function respostaDaFalha(
  resultado: Exclude<ResultadoDaGravacao, "OK">,
  reserva: Reserva,
  agora: Date,
): Promise<APIGatewayProxyStructuredResultV2> {
  switch (resultado) {
    case "DATAS_INDISPONIVEIS":
      return datasIndisponiveis(reserva, agora);
    case "VERSAO_ANTIGA":
      return respostaErro(409, "CONFLITO_VERSAO", "A reserva foi alterada por outra pessoa. Recarregue a página.");
    case "MUDANCA_GRANDE_DEMAIS":
      return respostaErro(422, "MUDANCA_GRANDE_DEMAIS", "A mudança tem noites demais para uma vez só. Cancele e crie outra reserva.");
    case "CONFLITO_TRANSACAO":
      return respostaErro(409, "CONFLITO_TRANSACAO", "Outra alteração aconteceu ao mesmo tempo. Tente novamente.");
  }
}

/** Fila é consequência: se falhar, a reserva já valeu. Devolve quantas pessoas avisar. */
async function atualizarFila(reserva: Reserva, liberouNoites: boolean, agora: Date): Promise<number> {
  try {
    if (liberouNoites) await promoverFilaDaCasa(reserva.casaId, agora);
    if (reserva.status !== "CONFIRMADA") return 0;
    return await marcarFilaParaAvisar(reserva.casaId, reserva.checkin, reserva.checkout, agora);
  } catch {
    return 0;
  }
}

export async function criarReservaManualHandler(
  evento: APIGatewayProxyEventV2,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = validarCorpo(evento, reservaManualSchema);
  if ("resposta" in corpo) return corpo.resposta;
  const entrada = corpo.dados;

  const casa = await obterResumoCasa(entrada.casaId);
  if (casa === undefined) return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  const precos = await precificar(entrada);
  if ("resposta" in precos) return precos.resposta;

  const agora = new Date();
  const agoraIso = formatarInstanteIso(agora);
  const status = statusDaReservaManual(entrada.checkout, hojeEmSaoPaulo(agora));
  const reserva: Reserva = {
    reservaId: ulid(),
    casaId: entrada.casaId,
    casaNome: casa.nome,
    status,
    origem: "MANUAL",
    ...camposDaEntrada(entrada, precos),
    pagamento: { situacao: "NAO_REGISTRADO" },
    // O token nunca é guardado; sem e-mail nesta fase, ele também não é entregue a ninguém.
    tokenAcessoHash: hashDoToken(gerarToken()),
    historico: [{ de: null, para: status, em: agoraIso, por: identidade.sub }],
    emailsEnviados: [],
    versao: 0,
    confirmadaEm: agoraIso,
    criadoEm: agoraIso,
    atualizadoEm: agoraIso,
  };

  const resultado = await criarReservaManual(reserva, agora);
  if (resultado !== "OK") return respostaDaFalha(resultado, reserva, agora);

  const filaParaAvisar = await atualizarFila(reserva, false, agora);
  return respostaJson(201, { reserva: projetarParaAdmin(reserva), filaParaAvisar });
}

export async function editarReservaHandler(
  id: string,
  evento: APIGatewayProxyEventV2,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = validarCorpo(evento, edicaoDeReservaSchema);
  if ("resposta" in corpo) return corpo.resposta;
  const { versao, ...entrada } = corpo.dados;

  if (!ehUlid(id)) return naoEncontrada();
  const anterior = await obterReserva(id);
  if (anterior === undefined) return naoEncontrada();
  if (anterior.status !== "CONFIRMADA" && anterior.status !== "CONCLUIDA") {
    return respostaErro(409, "TRANSICAO_INVALIDA", "Só reservas confirmadas ou concluídas podem ser editadas.", {
      status: anterior.status,
    });
  }
  if (entrada.casaId !== anterior.casaId) {
    return respostaErro(422, "CASA_IMUTAVEL", "Para mudar de casa, cancele esta reserva e crie outra.");
  }
  const precos = await precificar(entrada);
  if ("resposta" in precos) return precos.resposta;

  const agora = new Date();
  const agoraIso = formatarInstanteIso(agora);
  const status = statusDaReservaManual(entrada.checkout, hojeEmSaoPaulo(agora));
  const nova: Reserva = {
    ...anterior,
    status,
    ...camposDaEntrada(entrada, precos),
    versao: versao + 1,
    atualizadoEm: agoraIso,
    historico: [...anterior.historico, { de: anterior.status, para: status, em: agoraIso, por: identidade.sub, motivo: "Reserva editada" }],
  };

  const resultado = await regravarReserva(anterior, nova, versao, agora);
  if (resultado !== "OK") return respostaDaFalha(resultado, nova, agora);

  const liberouNoites = anterior.noites.some((noite) => !nova.noites.includes(noite));
  const filaParaAvisar = await atualizarFila(nova, liberouNoites, agora);
  return respostaJson(200, { reserva: projetarParaAdmin(nova), filaParaAvisar });
}
