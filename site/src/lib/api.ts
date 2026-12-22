/**
 * Cliente da API pública. É o ÚNICO lugar do site que fala com `/api/*` — os
 * componentes nunca chamam `fetch` direto (mesma regra do `@tado/shared` do
 * monorepo vizinho: um cliente tipado, um ponto de timeout e de erro).
 *
 * Mesma origem: em produção o CloudFront serve `/api/*` no mesmo domínio do site,
 * então não há CORS. Em desenvolvimento o servidor do Astro faz o proxy
 * (`PUBLIC_API_PROXY`, ver `astro.config.ts`) ou, sem AWS, responde o mock.
 */
import type { CasaPublicaDetalhe, CasaPublicaResumo, ConfigGeralPublica } from "@recanto/shared";

/** Nada de spinner infinito: passou disso, o usuário vê o erro e pode tentar de novo. */
export const TIMEOUT_MS = 10_000;

export type TipoErroApi = "REDE" | "TIMEOUT" | "NAO_ENCONTRADO" | "SERVIDOR";

/** Erro já classificado para a tela decidir a mensagem, sem olhar status HTTP. */
export class ErroApi extends Error {
  readonly tipo: TipoErroApi;
  readonly status: number | undefined;

  constructor(tipo: TipoErroApi, status?: number) {
    super(`Falha ao consultar a API: ${tipo}${status === undefined ? "" : ` (${String(status)})`}`);
    this.name = "ErroApi";
    this.tipo = tipo;
    this.status = status;
  }
}

function classificarStatus(status: number): TipoErroApi {
  return status === 404 ? "NAO_ENCONTRADO" : "SERVIDOR";
}

async function pedirJson<T>(caminho: string): Promise<T> {
  // `import.meta.env` é trocado por uma constante no build; sem a flag ligada, o
  // ramo do mock é removido e o módulo de exemplo nem entra no pacote de produção.
  if (import.meta.env.PUBLIC_API_MOCK === "1") {
    const { responderMock } = await import("../data/exemplo/mock");
    return (await responderMock(caminho)) as T;
  }

  let resposta: Response;
  try {
    resposta = await fetch(caminho, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (erro) {
    // `AbortSignal.timeout` rejeita com `TimeoutError`; qualquer outra falha é de rede.
    throw new ErroApi(erro instanceof DOMException && erro.name === "TimeoutError" ? "TIMEOUT" : "REDE");
  }

  if (!resposta.ok) throw new ErroApi(classificarStatus(resposta.status), resposta.status);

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
