/**
 * Configuração do login do admin, lida de `/admin/config.json`.
 *
 * Por que um arquivo e não variáveis de build: o build do site é o mesmo para `dev` e `prod`
 * (ADR-012) e roda SEM credenciais da AWS. O `scripts/publicar.sh` grava este arquivo a partir
 * das saídas da stack `auth` no momento da publicação. Nada aqui é segredo: o domínio da Hosted
 * UI e o id do App Client são públicos (o client não tem segredo; a segurança é o PKCE).
 */
import type { ConfigAdmin } from "./sessao";

const TIMEOUT_MS = 10_000;

/** `<prefixo>.auth.<regiao>.amazoncognito.com` e nada além: sem esquema, porta, caminho ou usuário. */
const FORMA_DOMINIO = /^[a-z0-9][a-z0-9-]{0,62}\.auth\.[a-z0-9-]+\.amazoncognito\.com$/;
/** Ids de App Client do Cognito: letras minúsculas e dígitos. */
const FORMA_CLIENT_ID = /^[a-z0-9]{10,64}$/;

export class ErroDeConfig extends Error {
  constructor(motivo: string) {
    super(`Configuração do admin inválida: ${motivo}`);
    this.name = "ErroDeConfig";
  }
}

export function validarConfigAdmin(valor: unknown): ConfigAdmin {
  if (typeof valor !== "object" || valor === null) throw new ErroDeConfig("não é um objeto");
  const { dominioLogin, clientId } = valor as Record<string, unknown>;
  if (typeof dominioLogin !== "string" || !FORMA_DOMINIO.test(dominioLogin)) {
    throw new ErroDeConfig("dominioLogin não é um domínio do Cognito");
  }
  if (typeof clientId !== "string" || !FORMA_CLIENT_ID.test(clientId)) {
    throw new ErroDeConfig("clientId fora do formato");
  }
  // Copia só os campos conhecidos: campo extra no arquivo nunca chega ao resto da SPA.
  return { dominioLogin, clientId };
}

export async function carregarConfigAdmin(buscar: typeof fetch = (...args) => fetch(...args)): Promise<ConfigAdmin> {
  let resposta: Response;
  try {
    resposta = await buscar("/admin/config.json", {
      cache: "no-store",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ErroDeConfig("não foi possível carregar o arquivo");
  }
  if (!resposta.ok) throw new ErroDeConfig(`o arquivo respondeu ${String(resposta.status)}`);

  let json: unknown;
  try {
    json = await resposta.json();
  } catch {
    throw new ErroDeConfig("o arquivo não é JSON");
  }
  return validarConfigAdmin(json);
}

/**
 * Em produção lê o `config.json`. No servidor de desenvolvimento (`astro dev`), onde o arquivo
 * não existe, aceita as variáveis `PUBLIC_ADMIN_LOGIN_DOMINIO` e `PUBLIC_ADMIN_CLIENT_ID`. A
 * checagem de `DEV` é trocada por constante no build, então o ramo some do pacote publicado.
 */
export function obterConfigAdmin(): Promise<ConfigAdmin> {
  if (import.meta.env.DEV) {
    const dominioLogin: unknown = import.meta.env.PUBLIC_ADMIN_LOGIN_DOMINIO;
    const clientId: unknown = import.meta.env.PUBLIC_ADMIN_CLIENT_ID;
    if (dominioLogin !== undefined && clientId !== undefined) {
      return Promise.resolve(validarConfigAdmin({ dominioLogin, clientId }));
    }
  }
  return carregarConfigAdmin();
}
