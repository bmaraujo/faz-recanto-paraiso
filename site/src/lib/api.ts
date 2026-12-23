/**
 * Cliente da API pública. É o ÚNICO lugar do site que fala com `/api/*` — os
 * componentes nunca chamam `fetch` direto (mesma regra do `@tado/shared` do
 * monorepo vizinho: um cliente tipado, um ponto de timeout e de erro).
 *
 * Mesma origem: em produção o CloudFront serve `/api/*` no mesmo domínio do site,
 * então não há CORS. Em desenvolvimento o servidor do Astro faz o proxy
 * (`PUBLIC_API_PROXY`, ver `astro.config.ts`) ou, sem AWS, responde o mock.
 */
import type { CasaPublicaDetalhe, CasaPublicaResumo, ConfigGeralPublica, Cotacao } from "@recanto/shared";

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
  /** Só em erro de regra (422): a mensagem pronta para a tela. */
  readonly corpo: CorpoDeErro | undefined;

  constructor(tipo: TipoErroApi, status?: number, corpo?: CorpoDeErro) {
    super(`Falha ao consultar a API: ${tipo}${status === undefined ? "" : ` (${String(status)})`}`);
    this.name = "ErroApi";
    this.tipo = tipo;
    this.status = status;
    this.corpo = corpo;
  }
}

function classificarStatus(status: number): TipoErroApi {
  if (status === 404) return "NAO_ENCONTRADO";
  return status === 422 ? "REGRA" : "SERVIDOR";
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

/** Só em erro 422 a mensagem do servidor é para o usuário; nos outros ela é interna. */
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

let configEmAndamento: Promise<ConfigGeralPublica> | undefined;

/**
 * A configuração pública muda raramente e várias ilhas a pedem na mesma página
 * (botão de WhatsApp, rodapé): uma única requisição serve a todas. Falha não fica
 * em cache, para a próxima tentativa poder dar certo.
 */
export function obterConfigPublica(): Promise<ConfigGeralPublica> {
  configEmAndamento ??= pedirJson<ConfigGeralPublica>("/api/config-publica").catch((erro: unknown) => {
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
  noitesOcupadas: string[];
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
