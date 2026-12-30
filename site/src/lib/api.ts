/**
 * Cliente da API pública. É o ÚNICO lugar do site que fala com `/api/*` — os
 * componentes nunca chamam `fetch` direto (mesma regra do `@tado/shared` do
 * monorepo vizinho: um cliente tipado, um ponto de timeout e de erro).
 *
 * Mesma origem: em produção o CloudFront serve `/api/*` no mesmo domínio do site,
 * então não há CORS. Em desenvolvimento o servidor do Astro faz o proxy
 * (`PUBLIC_API_PROXY`, ver `astro.config.ts`) ou, sem AWS, responde o mock.
 */
import type { CasaPublicaDetalhe, CasaPublicaResumo, ConfigPublicaResposta, Cotacao } from "@recanto/shared";

/** Nada de spinner infinito: passou disso, o usuário vê o erro e pode tentar de novo. */
export const TIMEOUT_MS = 10_000;
/** A cotação tem um valor local de reserva (UC-P03, E5), então espera menos. */
export const TIMEOUT_COTACAO_MS = 8_000;

export type TipoErroApi = "REDE" | "TIMEOUT" | "NAO_ENCONTRADO" | "REGRA" | "SERVIDOR";

/** Corpo de erro do contrato: `{ erro, mensagem, detalhes }`. */
export interface CorpoDeErro {
  erro: string;
  mensagem: string;
  detalhes: Record<string, unknown>;
}

/** Erro já classificado para a tela decidir a mensagem, sem olhar status HTTP. */
export class ErroApi extends Error {
  readonly tipo: TipoErroApi;
  readonly status: number | undefined;
  /** Só em erro de regra (400, 409, 422, 429): a mensagem pronta para a tela e o código. */
  readonly corpo: CorpoDeErro | undefined;

  constructor(tipo: TipoErroApi, status?: number, corpo?: CorpoDeErro) {
    super(`Falha ao consultar a API: ${tipo}${status === undefined ? "" : ` (${String(status)})`}`);
    this.name = "ErroApi";
    this.tipo = tipo;
    this.status = status;
    this.corpo = corpo;
  }
}

/** Status em que o servidor explica o motivo e a mensagem é para o usuário: dados inválidos,
 * regra de negócio, datas tomadas e limite de pedidos. */
const STATUS_DE_REGRA = new Set([400, 409, 422, 429]);

function classificarStatus(status: number): TipoErroApi {
  if (status === 404) return "NAO_ENCONTRADO";
  return STATUS_DE_REGRA.has(status) ? "REGRA" : "SERVIDOR";
}

function ehCorpoDeErro(valor: unknown): valor is CorpoDeErro {
  return (
    typeof valor === "object" &&
    valor !== null &&
    typeof (valor as CorpoDeErro).erro === "string" &&
    typeof (valor as CorpoDeErro).mensagem === "string"
  );
}

interface OpcoesDaChamada {
  /** Corpo JSON; presente → `POST`. */
  corpo?: unknown;
  timeoutMs?: number;
}

/** Só nos erros de regra a mensagem do servidor é para o usuário; nos outros ela é interna. */
async function lerCorpoDeErro(resposta: Response): Promise<CorpoDeErro | undefined> {
  try {
    const json: unknown = await resposta.json();
    return ehCorpoDeErro(json) ? json : undefined;
  } catch {
    return undefined;
  }
}

async function pedirJson<T>(caminho: string, opcoes: OpcoesDaChamada = {}): Promise<T> {
  // `import.meta.env` é trocado por uma constante no build; sem a flag ligada, o
  // ramo do mock é removido e o módulo de exemplo nem entra no pacote de produção.
  if (import.meta.env.PUBLIC_API_MOCK === "1") {
    const { responderMock } = await import("../data/exemplo/mock");
    return (await responderMock(caminho, opcoes.corpo)) as T;
  }

  let resposta: Response;
  try {
    const temCorpo = opcoes.corpo !== undefined;
    resposta = await fetch(caminho, {
      method: temCorpo ? "POST" : "GET",
      headers: temCorpo
        ? { accept: "application/json", "content-type": "application/json" }
        : { accept: "application/json" },
      body: temCorpo ? JSON.stringify(opcoes.corpo) : undefined,
      signal: AbortSignal.timeout(opcoes.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (erro) {
    // `AbortSignal.timeout` rejeita com `TimeoutError`; qualquer outra falha é de rede.
    throw new ErroApi(erro instanceof DOMException && erro.name === "TimeoutError" ? "TIMEOUT" : "REDE");
  }

  if (!resposta.ok) {
    const tipo = classificarStatus(resposta.status);
    throw new ErroApi(tipo, resposta.status, tipo === "REGRA" ? await lerCorpoDeErro(resposta) : undefined);
  }

  try {
    return (await resposta.json()) as T;
  } catch {
    throw new ErroApi("SERVIDOR", resposta.status);
  }
}

export async function listarCasas(): Promise<CasaPublicaResumo[]> {
  const { casas } = await pedirJson<{ casas: CasaPublicaResumo[] }>("/api/casas");
  return casas;
}

export function obterCasa(slug: string): Promise<CasaPublicaDetalhe> {
  // O slug vem da URL do navegador: o `encodeURIComponent` impede que ele
  // acrescente `/` ou `?` ao caminho da requisição.
  return pedirJson<CasaPublicaDetalhe>(`/api/casas/${encodeURIComponent(slug)}`);
}

let configEmAndamento: Promise<ConfigPublicaResposta> | undefined;

/**
 * A configuração pública muda raramente e várias ilhas a pedem na mesma página
 * (botão de WhatsApp, rodapé): uma única requisição serve a todas. Falha não fica
 * em cache, para a próxima tentativa poder dar certo.
 */
export function obterConfigPublica(): Promise<ConfigPublicaResposta> {
  configEmAndamento ??= pedirJson<ConfigPublicaResposta>("/api/config-publica").catch((erro: unknown) => {
    configEmAndamento = undefined;
    throw erro;
  });
  return configEmAndamento;
}

/** Só para testes: zera o cache de `obterConfigPublica`. */
export function reiniciarCacheDaConfig(): void {
  configEmAndamento = undefined;
}

// ---------------------------------------------------------------------------
// Disponibilidade e cotação (UC-P02, UC-P03)
// ---------------------------------------------------------------------------

export interface Disponibilidade {
  casaId: string;
  de: string;
  ate: string;
  /** Ocupadas de forma firme: reserva confirmada, bloqueio ou evento externo. */
  noitesOcupadas: string[];
  /** Pré-reserva dentro do prazo (ADR-014). Opcional por compatibilidade com um servidor antigo. */
  noitesReservadas?: string[];
}

export function obterDisponibilidade(casaId: string, de: string, ate: string): Promise<Disponibilidade> {
  const consulta = new URLSearchParams({ de, ate });
  return pedirJson<Disponibilidade>(`/api/casas/${encodeURIComponent(casaId)}/disponibilidade?${consulta.toString()}`);
}

/** Resposta de `POST /api/cotacao`: a cotação oficial mais o estado de disponibilidade. */
export interface CotacaoDoServidor extends Cotacao {
  disponivel: boolean;
  noitesIndisponiveis: string[];
  estimativa: boolean;
  avisoEstimativa: string;
}

export interface PedidoDeCotacao {
  casaId: string;
  checkin: string;
  checkout: string;
  hospedes: number;
}

/** Nunca envia valor em dinheiro: o servidor recalcula tudo (UC-P03, armadilha 5). */
export function cotar(pedido: PedidoDeCotacao): Promise<CotacaoDoServidor> {
  return pedirJson<CotacaoDoServidor>("/api/cotacao", { corpo: pedido, timeoutMs: TIMEOUT_COTACAO_MS });
}

// ---------------------------------------------------------------------------
// Pedido pelo WhatsApp e fila de espera (UC-P04, UC-P06, UC-P07, UC-P09)
// ---------------------------------------------------------------------------

/** Escrita: espera um pouco mais que a leitura, mas nunca deixa a pessoa sem resposta. */
const TIMEOUT_PEDIDO_MS = 12_000;

export interface DadosDoPedido {
  casaId: string;
  checkin: string;
  checkout: string;
  hospedes: number;
  nome: string;
  email: string;
  telefone: string;
  /** Honeypot: um campo escondido que uma pessoa nunca preenche. */
  _hp: string;
  /** Milissegundos entre abrir e enviar o formulário. */
  _t: number;
}

export interface SolicitacaoCriada {
  reservaId: string;
  codigo: string;
  status: string;
  expiraEm: string;
  valores: Cotacao;
  token: string;
  /** Só no canal WhatsApp e se a fazenda tem número configurado. */
  whatsappUrl?: string;
}

export function criarSolicitacao(
  dados: DadosDoPedido & { canal: "SITE" | "WHATSAPP"; aceiteTermos: true },
): Promise<SolicitacaoCriada> {
  return pedirJson<SolicitacaoCriada>("/api/solicitacoes", { corpo: dados, timeoutMs: TIMEOUT_PEDIDO_MS });
}

export interface EntradaNaFilaCriada {
  esperaId: string;
  status: string;
  checkin: string;
  checkout: string;
  expiraEm: string;
  token: string;
}

export function entrarNaFila(
  dados: DadosDoPedido & { aceiteAviso: true; aceitePrivacidade: true },
): Promise<EntradaNaFilaCriada> {
  return pedirJson<EntradaNaFilaCriada>("/api/fila", { corpo: dados, timeoutMs: TIMEOUT_PEDIDO_MS });
}

export interface SolicitacaoVista {
  reservaId: string;
  codigo: string;
  status: "SOLICITADA" | "CONFIRMADA" | "RECUSADA" | "EXPIRADA" | "CANCELADA" | "CONCLUIDA";
  casaNome: string;
  checkin: string;
  checkout: string;
  hospedes: number;
  valores: Cotacao;
  expiraEm?: string;
}

/** O token vai na querystring (`?t=`), como o contrato pede; nunca em log nem em corpo de erro. */
function comToken(caminho: string, token: string): string {
  return `${caminho}?${new URLSearchParams({ t: token }).toString()}`;
}

export function consultarSolicitacao(id: string, token: string): Promise<SolicitacaoVista> {
  return pedirJson<SolicitacaoVista>(comToken(`/api/solicitacoes/${encodeURIComponent(id)}`, token));
}

export function cancelarSolicitacao(id: string, token: string): Promise<SolicitacaoVista> {
  return pedirJson<SolicitacaoVista>(comToken(`/api/solicitacoes/${encodeURIComponent(id)}/cancelar`, token), {
    corpo: {},
    timeoutMs: TIMEOUT_PEDIDO_MS,
  });
}

export interface EntradaDaFilaVista {
  esperaId: string;
  status: "AGUARDANDO" | "PROMOVIDA" | "ENCERRADA" | "EXPIRADA" | "CANCELADA";
  casaNome: string;
  checkin: string;
  checkout: string;
  hospedes: number;
  expiraEm: string;
  /** Só enquanto aguarda. */
  posicao?: number;
  /** O admin confirmou estas datas para outra pessoa; a fila ainda não foi encerrada (sem e-mail na V1). */
  datasConfirmadas?: boolean;
  /** Só quando promovida: a reserva em que a entrada virou. */
  reservaId?: string;
  codigo?: string;
  whatsappUrl?: string;
}

export function consultarFila(id: string, token: string): Promise<EntradaDaFilaVista> {
  return pedirJson<EntradaDaFilaVista>(comToken(`/api/fila/${encodeURIComponent(id)}`, token));
}

export function sairDaFila(id: string, token: string): Promise<{ esperaId: string; status: string }> {
  return pedirJson(comToken(`/api/fila/${encodeURIComponent(id)}/cancelar`, token), {
    corpo: {},
    timeoutMs: TIMEOUT_PEDIDO_MS,
  });
}
