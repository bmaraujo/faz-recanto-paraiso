/**
 * Rotas de reservas e fila do backoffice (UC-A06..A09, UC-A17). `api-admin.ts` autentica
 * (RN8) e roteia para cá.
 *
 * - `GET  /api/admin/reservas?de=&ate=&status=&casaId=&q=`
 * - `GET  /api/admin/reservas/{id}`
 * - `POST /api/admin/reservas/{id}/confirmar | recusar | cancelar | estender-prazo`
 * - `GET  /api/admin/fila?casaId=`   e   `DELETE /api/admin/fila/{esperaId}`
 *
 * Fase sem e-mail: nenhuma rota avisa o hóspede. A resposta diz isso (`emailEnviado: false`)
 * para o admin saber que precisa falar com a pessoa pelo WhatsApp.
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import {
  MAX_HORAS_ESTENDER_PRAZO,
  calcularCotacao,
  cancelarReservaAdminSchema,
  confirmarReservaSchema,
  consultaFilaAdminSchema,
  consultaReservasSchema,
  ehErroCotacao,
  ehUlid,
  estenderPrazoSchema,
  formatarInstanteIso,
  hojeEmSaoPaulo,
  recusarReservaSchema,
} from "@recanto/shared";

import { periodosSeSobrepoem, type EntradaDaFila } from "../domain/fila";
import type { Reserva } from "../domain/reservas";
import type { Identidade } from "../lib/auth";
import { listarCasas, obterConfigGeral, obterConfigPrecos } from "../lib/db";
import { encerrarEntrada, listarFilaDaCasa, marcarFilaParaAvisar, obterEntradaDaFila, promoverFilaDaCasa } from "../lib/fila";
import { lerCorpoJson, respostaErro, respostaJson } from "../lib/http";
import {
  confirmarReserva,
  estenderPrazoDaReserva,
  liberarReserva,
  listarReservas,
  obterReserva,
  type PedidoDeLiberacao,
} from "../lib/reservas";

export const ROTA_RESERVA_POR_ID = /^\/api\/admin\/reservas\/([^/]+)$/;
export const ROTA_RESERVA_ACAO = /^\/api\/admin\/reservas\/([^/]+)\/(confirmar|recusar|cancelar|estender-prazo)$/;
export const ROTA_FILA_POR_ID = /^\/api\/admin\/fila\/([^/]+)$/;

const MS_POR_HORA = 3_600_000;
const MAX_DIAS_DE_PRAZO = 30;

const naoEncontrada = () => respostaErro(404, "NAO_ENCONTRADO", "Reserva não encontrada.");

/** O que o admin vê: tudo, menos o que é só do servidor (chaves, índices e o hash do token). */
export function projetarParaAdmin(reserva: Reserva) {
  const { tokenAcessoHash: _hash, ...resto } = reserva as Reserva & Record<string, unknown>;
  const { PK: _pk, SK: _sk, GSI1PK: _g1, GSI1SK: _g2, ttl: _ttl, ...visivel } = resto;
  return visivel;
}

function projetarEntradaParaAdmin(entrada: EntradaDaFila) {
  const { tokenAcessoHash: _hash, ...resto } = entrada as EntradaDaFila & Record<string, unknown>;
  const { PK: _pk, SK: _sk, GSI1PK: _g1, GSI1SK: _g2, ttl: _ttl, ...visivel } = resto;
  // Derivado para a tela não repetir a regra: aguardando + datas confirmadas = o admin precisa avisar.
  return { ...visivel, precisaAvisar: entrada.status === "AGUARDANDO" && entrada.datasConfirmadasEm !== undefined };
}

/** Promover a fila é consequência de liberar noites: se falhar, a ação do admin já valeu. */
async function promoverFilaSemFalhar(casaId: string): Promise<void> {
  try {
    await promoverFilaDaCasa(casaId, new Date());
  } catch {
    // Sem logger no projeto ainda; a fila é promovida na próxima visita ou liberação.
  }
}

const AVISO_SEM_EMAIL = "O envio de e-mails ainda não está ativo: avise o hóspede pelo WhatsApp.";

export async function listarReservasHandler(evento: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const consulta = consultaReservasSchema.safeParse(evento.queryStringParameters ?? {});
  if (!consulta.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Filtros inválidos.", { campos: consulta.error.issues.map((i) => i.path.join(".")) });
  }
  const { de, ate, casaId, q, status } = consulta.data;

  const todas = await listarReservas({ ...(de === undefined ? {} : { de }), ...(ate === undefined ? {} : { ate }) });
  const busca = q?.toLowerCase();

  const reservas = todas
    .filter((r) => status.length === 0 || status.includes(r.status))
    .filter((r) => casaId === undefined || r.casaId === casaId)
    .filter(
      (r) =>
        busca === undefined ||
        r.hospede.nome.toLowerCase().includes(busca) ||
        r.hospede.email.includes(busca) ||
        r.hospede.telefone.includes(busca),
    );

  return respostaJson(200, { reservas: reservas.map(projetarParaAdmin) }, { "cache-control": "no-store" });
}

export async function obterReservaAdminHandler(id: string): Promise<APIGatewayProxyStructuredResultV2> {
  if (!ehUlid(id)) return naoEncontrada();
  const reserva = await obterReserva(id);
  if (reserva === undefined) return naoEncontrada();

  // A fila das mesmas noites aparece junto da reserva pendente: o admin decide sabendo quem espera.
  const fila = reserva.status === "SOLICITADA" ? await listarFilaDaCasa(reserva.casaId) : [];
  const dasMesmasNoites = fila.filter((entrada) => periodosSeSobrepoem(entrada, reserva));

  return respostaJson(200, { ...projetarParaAdmin(reserva), fila: dasMesmasNoites.map(projetarEntradaParaAdmin) }, { "cache-control": "no-store" });
}

function transicaoInvalida(reserva: Reserva): APIGatewayProxyStructuredResultV2 {
  return respostaErro(409, "TRANSICAO_INVALIDA", `Esta reserva está ${reserva.status.toLowerCase()} e não pode mais mudar assim.`, {
    status: reserva.status,
  });
}

function datasIndisponiveis(): APIGatewayProxyStructuredResultV2 {
  return respostaErro(
    409,
    "DATAS_INDISPONIVEIS",
    "Esta solicitação expirou e as datas foram tomadas por outra reserva. Veja a agenda.",
  );
}

export async function confirmarReservaHandler(
  id: string,
  evento: APIGatewayProxyEventV2,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;
  const entrada = confirmarReservaSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados inválidos.", { campos: entrada.error.issues.map((i) => i.path.join(".")) });
  }

  if (!ehUlid(id)) return naoEncontrada();
  const reserva = await obterReserva(id);
  if (reserva === undefined) return naoEncontrada();
  if (reserva.status !== "SOLICITADA") return transicaoInvalida(reserva);

  let valores = reserva.valores;
  if (entrada.data.descontoCentavos > 0) {
    const teto = reserva.valores.subtotalDiariasCentavos + reserva.valores.acrescimoHospedesCentavos;
    if (entrada.data.descontoCentavos > teto) {
      return respostaErro(422, "DESCONTO_INVALIDO", "O desconto não pode ser maior que o valor das diárias.");
    }
    const configPrecos = await obterConfigPrecos(reserva.casaId);
    if (configPrecos === undefined) return respostaErro(404, "NAO_ENCONTRADO", "Casa sem preços configurados.");
    const recalculada = calcularCotacao(configPrecos, {
      checkin: reserva.checkin,
      checkout: reserva.checkout,
      hospedes: reserva.hospedes,
      // Recalcula "como se fosse no dia do pedido": a antecedência é regra do pedido, não da confirmação.
      hoje: hojeEmSaoPaulo(new Date(reserva.criadoEm)),
      configGeral: await obterConfigGeral(),
      descontoCentavos: entrada.data.descontoCentavos,
    });
    if (ehErroCotacao(recalculada)) return respostaErro(422, recalculada.erro, recalculada.mensagem, recalculada.detalhes);
    valores = recalculada;
  }

  const agora = new Date();
  const resultado = await confirmarReserva(
    id,
    { por: identidade.sub, valores, ...(entrada.data.observacaoInterna === undefined || entrada.data.observacaoInterna === "" ? {} : { observacaoInterna: entrada.data.observacaoInterna }) },
    agora,
  );

  switch (resultado.resultado) {
    case "NAO_ENCONTRADA":
      return naoEncontrada();
    case "TRANSICAO_INVALIDA":
      return transicaoInvalida(resultado.reserva);
    case "DATAS_INDISPONIVEIS":
      return datasIndisponiveis();
    case "OK": {
      // As noites agora são firmes: quem aguardava por elas não vai ser promovido. Sem e-mail, a fila
      // NÃO é apagada: as entradas ficam "para avisar" até o admin dizer que avisou (DELETE da entrada).
      let filaParaAvisar = 0;
      try {
        filaParaAvisar = await marcarFilaParaAvisar(reserva.casaId, reserva.checkin, reserva.checkout, agora);
      } catch {
        // Melhor esforço: a confirmação já valeu; a entrada vence sozinha 12 h antes do check-in.
      }
      return respostaJson(200, {
        reserva: projetarParaAdmin(resultado.reserva),
        filaParaAvisar,
        emailEnviado: false,
        avisoEmail: AVISO_SEM_EMAIL,
      });
    }
  }
}

async function liberar(
  id: string,
  pedido: PedidoDeLiberacao,
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!ehUlid(id)) return naoEncontrada();
  const resultado = await liberarReserva(id, pedido, new Date());
  switch (resultado.resultado) {
    case "NAO_ENCONTRADA":
      return naoEncontrada();
    case "TRANSICAO_INVALIDA":
      return transicaoInvalida(resultado.reserva);
    case "JA_ESTAVA":
    case "OK": {
      const reserva = resultado.reserva;
      if (resultado.resultado === "OK") await promoverFilaSemFalhar(reserva.casaId);
      return respostaJson(200, { reserva: projetarParaAdmin(reserva), emailEnviado: false, avisoEmail: AVISO_SEM_EMAIL });
    }
  }
}

export async function recusarReservaHandler(id: string, evento: APIGatewayProxyEventV2, identidade: Identidade): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;
  const entrada = recusarReservaSchema.safeParse(corpo.dados);
  if (!entrada.success) return respostaErro(400, "ENTRADA_INVALIDA", "Informe o motivo da recusa.", { campos: ["motivo"] });

  return liberar(id, {
    para: "RECUSADA",
    por: identidade.sub,
    motivo: entrada.data.motivo,
    expirarDoBanco: true,
    extras: { motivoInterno: entrada.data.motivo },
  });
}

export async function cancelarReservaAdminHandler(id: string, evento: APIGatewayProxyEventV2, identidade: Identidade): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;
  const entrada = cancelarReservaAdminSchema.safeParse(corpo.dados);
  if (!entrada.success) return respostaErro(400, "ENTRADA_INVALIDA", "Informe o motivo do cancelamento.", { campos: ["motivo"] });

  return liberar(id, {
    para: "CANCELADA",
    por: identidade.sub,
    motivo: entrada.data.motivo,
    expirarDoBanco: true,
    extras: {
      canceladaEm: formatarInstanteIso(new Date()),
      canceladoPor: entrada.data.solicitadoPeloHospede ? "HOSPEDE" : "ADMIN",
      motivoInterno: entrada.data.motivo,
    },
  });
}

export async function estenderPrazoHandler(id: string, evento: APIGatewayProxyEventV2, identidade: Identidade): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;
  const entrada = estenderPrazoSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(422, "PRAZO_INVALIDO", `Informe de 1 a ${String(MAX_HORAS_ESTENDER_PRAZO)} horas. Para segurar mais tempo, confirme a reserva.`);
  }

  if (!ehUlid(id)) return naoEncontrada();
  const reserva = await obterReserva(id);
  if (reserva === undefined) return naoEncontrada();
  if (reserva.status !== "SOLICITADA") return transicaoInvalida(reserva);

  const agora = new Date();
  // Soma ao prazo atual se ainda vale; se já passou, conta a partir de agora.
  const atual = reserva.expiraEm === undefined ? agora : new Date(reserva.expiraEm);
  const base = atual.getTime() > agora.getTime() ? atual : agora;
  const novoPrazo = new Date(base.getTime() + entrada.data.horasAdicionais * MS_POR_HORA);
  if (novoPrazo.getTime() > agora.getTime() + MAX_DIAS_DE_PRAZO * 24 * MS_POR_HORA) {
    return respostaErro(422, "PRAZO_INVALIDO", `Prazo máximo de ${String(MAX_DIAS_DE_PRAZO)} dias. Para segurar mais tempo, confirme a reserva.`);
  }

  const resultado = await estenderPrazoDaReserva(id, novoPrazo, identidade.sub, agora);
  switch (resultado.resultado) {
    case "NAO_ENCONTRADA":
      return naoEncontrada();
    case "TRANSICAO_INVALIDA":
      return transicaoInvalida(resultado.reserva);
    case "DATAS_INDISPONIVEIS":
      return datasIndisponiveis();
    case "OK":
      return respostaJson(200, { reserva: projetarParaAdmin(resultado.reserva), emailEnviado: false, avisoEmail: AVISO_SEM_EMAIL });
  }
}

// ---------------------------------------------------------------------------
// Fila (UC-A17)
// ---------------------------------------------------------------------------

export async function listarFilaAdminHandler(evento: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const consulta = consultaFilaAdminSchema.safeParse(evento.queryStringParameters ?? {});
  if (!consulta.success) return respostaErro(400, "ENTRADA_INVALIDA", "Filtros inválidos.", { campos: ["casaId"] });

  // Sem casa, junta as casas (poucas por fazenda), uma consulta de índice cada: nunca `Scan`.
  const casaIds = consulta.data.casaId === undefined ? (await listarCasas()).map((c) => c.casaId) : [consulta.data.casaId];
  const grupos = await Promise.all(casaIds.map((casaId) => listarFilaDaCasa(casaId)));
  const fila = grupos.flat().sort((a, b) => `${a.criadoEm}#${a.esperaId}`.localeCompare(`${b.criadoEm}#${b.esperaId}`));

  return respostaJson(200, { fila: fila.map(projetarEntradaParaAdmin) }, { "cache-control": "no-store" });
}

/** `DELETE /api/admin/fila/{esperaId}`: idempotente, sempre `200` para quem já saiu (UC-A17, RN). */
export async function removerEntradaDaFilaHandler(esperaId: string): Promise<APIGatewayProxyStructuredResultV2> {
  if (!ehUlid(esperaId)) return respostaErro(404, "NAO_ENCONTRADO", "Entrada não encontrada.");
  const entrada = await obterEntradaDaFila(esperaId);
  if (entrada === undefined) return respostaErro(404, "NAO_ENCONTRADO", "Entrada não encontrada.");

  if (entrada.status === "AGUARDANDO") await encerrarEntrada(entrada, "ENCERRADA", new Date());
  const atual = (await obterEntradaDaFila(esperaId)) ?? entrada;
  return respostaJson(200, { entrada: projetarEntradaParaAdmin(atual) });
}
