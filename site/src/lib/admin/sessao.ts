/**
 * Sessão do administrador: Authorization Code + PKCE contra a Hosted UI do Cognito.
 * docs/03-tecnico/08-autenticacao-e-autorizacao.md, docs/02-casos-de-uso/admin/UC-A01-autenticar.md.
 *
 * Decisões (e por quê):
 * - **Code + PKCE, nunca fluxo implícito**: o implícito devolve o token na URL, que vai para
 *   o histórico e para o `Referer`.
 * - **`state` de uso único**, conferido ANTES de trocar o `code` (E3): sem isso, um atacante
 *   poderia fazer o admin logar na conta dele (login CSRF).
 * - **`sessionStorage` para os tokens de acesso e de identidade**: não vai em requisição
 *   automática (ao contrário de cookie) e morre ao fechar a aba.
 * - **Refresh token só em memória**: o mais poderoso dos três, então nunca toca o storage.
 *   Custo assumido: recarregar a página depois de 1 h pede novo login.
 * - **Nada aqui prova autorização.** Ler o grupo do JWT serve só para a tela explicar o
 *   que houve (E2); quem decide é o servidor, em toda chamada.
 *
 * O ambiente (storage, fetch, relógio, aleatório, SHA-256) é injetado para os testes
 * conferirem cada caminho de erro sem navegador.
 */

const CHAVE_PKCE = "recanto.admin.pkce";
const CHAVE_TOKENS = "recanto.admin.tokens";

const CAMINHO_CALLBACK = "/admin/callback";
const CAMINHO_ADMIN = "/admin";

/** Renova quando faltam menos que isto (doc 08: "renova quando faltam < 5 min"). */
const MARGEM_DE_RENOVACAO_MS = 5 * 60 * 1000;
const TIMEOUT_DO_COGNITO_MS = 10_000;
const BYTES_DO_VERIFICADOR = 32; // 43 caracteres em base64url (RFC 7636: 43 a 128)
const BYTES_DO_STATE = 16;

const FORMA_DESTINO = /^\/admin(\/[A-Za-z0-9._~\-/%]*)?(\?[A-Za-z0-9._~\-=&%]*)?$/;

export interface ConfigAdmin {
  /** Domínio da Hosted UI, sem esquema: `<prefixo>.auth.sa-east-1.amazoncognito.com`. */
  dominioLogin: string;
  clientId: string;
}

export interface Ambiente {
  armazenamento: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  buscar: typeof fetch;
  /** Milissegundos desde 1970. */
  agora: () => number;
  /** `window.location.origin`. */
  origem: string;
  aleatorio: (bytes: number) => Uint8Array;
  sha256: (texto: string) => Promise<Uint8Array>;
}

export type TipoErroLogin = "ESTADO_INVALIDO" | "NEGADO" | "CODIGO_INVALIDO" | "SERVICO_INDISPONIVEL";

export class ErroLogin extends Error {
  readonly tipo: TipoErroLogin;
  constructor(tipo: TipoErroLogin) {
    super(`Falha no login: ${tipo}`);
    this.name = "ErroLogin";
    this.tipo = tipo;
  }
}

export type ResultadoToken =
  | { tipo: "ok"; token: string }
  /** Não há login, ou ele acabou: ir para a Hosted UI. */
  | { tipo: "sem-sessao" }
  /** O token venceu e não deu para renovar por falta de rede: a sessão continua, só falta sinal. */
  | { tipo: "sem-conexao" };

export interface Identidade {
  email: string | undefined;
  ehAdmin: boolean;
}

interface TokensGuardados {
  acesso: string;
  identidade: string;
  expiraEm: number;
}

interface PkceGuardado {
  verificador: string;
  state: string;
  destino: string;
}

/**
 * Só aceita uma rota do próprio `/admin`. Sem isto, `?destino=https://site-falso` viraria
 * um redirecionamento aberto logo depois de o admin digitar a senha.
 */
export function destinoSeguro(destino: unknown): string {
  if (typeof destino !== "string") return CAMINHO_ADMIN;
  if (!FORMA_DESTINO.test(destino)) return CAMINHO_ADMIN;
  if (destino.includes("..")) return CAMINHO_ADMIN;
  // Voltar para o callback faria o login girar em círculo.
  if (destino === CAMINHO_CALLBACK || destino.startsWith(`${CAMINHO_CALLBACK}/`) || destino.startsWith(`${CAMINHO_CALLBACK}?`)) {
    return CAMINHO_ADMIN;
  }
  return destino;
}

function emBase64Url(bytes: Uint8Array): string {
  let binario = "";
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function lerPayload(jwt: string): Record<string, unknown> | undefined {
  const parte = jwt.split(".")[1];
  if (parte === undefined) return undefined;
  try {
    const base64 = parte.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const json: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof json === "object" && json !== null ? (json as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function ehTokensGuardados(valor: unknown): valor is TokensGuardados {
  if (typeof valor !== "object" || valor === null) return false;
  const v = valor as Record<string, unknown>;
  return typeof v.acesso === "string" && typeof v.identidade === "string" && typeof v.expiraEm === "number";
}

function ehPkceGuardado(valor: unknown): valor is PkceGuardado {
  if (typeof valor !== "object" || valor === null) return false;
  const v = valor as Record<string, unknown>;
  return typeof v.verificador === "string" && typeof v.state === "string" && typeof v.destino === "string";
}

interface RespostaDeTokens {
  access_token: string;
  id_token: string;
  expires_in: number;
  refresh_token?: string;
}

function ehRespostaDeTokens(valor: unknown): valor is RespostaDeTokens {
  if (typeof valor !== "object" || valor === null) return false;
  const v = valor as Record<string, unknown>;
  return (
    typeof v.access_token === "string" &&
    typeof v.id_token === "string" &&
    typeof v.expires_in === "number" &&
    (v.refresh_token === undefined || typeof v.refresh_token === "string")
  );
}

type FalhaDaTroca = "recusado" | "sem-rede";

export class Sessao {
  private refreshToken: string | undefined;
  private renovacaoEmAndamento: Promise<true | FalhaDaTroca> | undefined;

  constructor(
    private readonly config: ConfigAdmin,
    private readonly ambiente: Ambiente,
  ) {}

  // ------------------------------------------------------------------ login

  /** Gera o PKCE, guarda o que a volta precisa e devolve a URL da Hosted UI. */
  async iniciarLogin(destino: string): Promise<string> {
    const verificador = emBase64Url(this.ambiente.aleatorio(BYTES_DO_VERIFICADOR));
    const state = emBase64Url(this.ambiente.aleatorio(BYTES_DO_STATE));
    const desafio = emBase64Url(await this.ambiente.sha256(verificador));

    const pkce: PkceGuardado = { verificador, state, destino: destinoSeguro(destino) };
    this.ambiente.armazenamento.setItem(CHAVE_PKCE, JSON.stringify(pkce));

    const url = new URL(`https://${this.config.dominioLogin}/oauth2/authorize`);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("redirect_uri", this.urlDoCallback());
    url.searchParams.set("scope", "openid email");
    url.searchParams.set("state", state);
    url.searchParams.set("code_challenge", desafio);
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  /**
   * Trata `/admin/callback?code=...&state=...`. O state é conferido e descartado ANTES de
   * qualquer chamada ao Cognito: se não bate, o `code` nem sai do navegador (E3).
   */
  async concluirLogin(consulta: string): Promise<{ destino: string }> {
    const parametros = new URLSearchParams(consulta);
    const guardado = this.lerEDescartarPkce();

    const stateRecebido = parametros.get("state");
    if (guardado === undefined || stateRecebido === null || stateRecebido !== guardado.state) {
      throw new ErroLogin("ESTADO_INVALIDO");
    }
    if (parametros.has("error")) throw new ErroLogin("NEGADO");

    const code = parametros.get("code");
    if (code === null || code === "") throw new ErroLogin("CODIGO_INVALIDO");

    const resultado = await this.pedirTokens(
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id: this.config.clientId,
        code,
        redirect_uri: this.urlDoCallback(),
        code_verifier: guardado.verificador,
      }),
    );
    if (resultado === "sem-rede") throw new ErroLogin("SERVICO_INDISPONIVEL");
    if (resultado === "recusado") throw new ErroLogin("CODIGO_INVALIDO");
    if (resultado === "resposta-invalida") throw new ErroLogin("SERVICO_INDISPONIVEL");

    this.guardarTokens(resultado);
    return { destino: guardado.destino };
  }

  // ------------------------------------------------------------------ tokens

  estaAutenticado(): boolean {
    const tokens = this.lerTokens();
    return tokens !== undefined && tokens.expiraEm > this.ambiente.agora();
  }

  /** O token para o `Authorization: Bearer`, renovando em silêncio quando precisa (A2). */
  async obterToken(): Promise<ResultadoToken> {
    const tokens = this.lerTokens();
    if (tokens === undefined) return { tipo: "sem-sessao" };

    const agora = this.ambiente.agora();
    const venceu = tokens.expiraEm <= agora;
    const perto = tokens.expiraEm - agora < MARGEM_DE_RENOVACAO_MS;
    if (!perto) return { tipo: "ok", token: tokens.acesso };

    if (this.refreshToken === undefined) {
      if (!venceu) return { tipo: "ok", token: tokens.acesso };
      this.limpar();
      return { tipo: "sem-sessao" };
    }

    const resultado = await this.renovar();
    if (resultado === true) {
      const novos = this.lerTokens();
      return novos === undefined ? { tipo: "sem-sessao" } : { tipo: "ok", token: novos.acesso };
    }
    if (resultado === "recusado") {
      this.limpar();
      return { tipo: "sem-sessao" };
    }
    // Sem rede: o token ainda vale? Então segue. Não derruba o admin por sinal ruim.
    return venceu ? { tipo: "sem-conexao" } : { tipo: "ok", token: tokens.acesso };
  }

  /** Para um `401` em meio a uma ação: força uma renovação e diz se deu certo. */
  async renovarAgora(): Promise<ResultadoToken> {
    if (this.refreshToken === undefined) {
      this.limpar();
      return { tipo: "sem-sessao" };
    }
    const resultado = await this.renovar();
    if (resultado === true) return this.obterToken();
    if (resultado === "recusado") {
      this.limpar();
      return { tipo: "sem-sessao" };
    }
    return { tipo: "sem-conexao" };
  }

  identidade(): Identidade | undefined {
    const tokens = this.lerTokens();
    if (tokens === undefined) return undefined;
    const acesso = lerPayload(tokens.acesso);
    const identidade = lerPayload(tokens.identidade);
    const grupos = acesso?.["cognito:groups"];
    const email = identidade?.email;
    return {
      email: typeof email === "string" ? email : undefined,
      ehAdmin: Array.isArray(grupos) && grupos.includes("admin"),
    };
  }

  /** Limpa tudo e devolve a URL de logout da Hosted UI (A7). */
  sair(): string {
    this.limpar();
    const url = new URL(`https://${this.config.dominioLogin}/logout`);
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("logout_uri", `${this.ambiente.origem}${CAMINHO_ADMIN}`);
    return url.toString();
  }

  // ------------------------------------------------------------------ internos

  private urlDoCallback(): string {
    return `${this.ambiente.origem}${CAMINHO_CALLBACK}`;
  }

  private lerEDescartarPkce(): PkceGuardado | undefined {
    const bruto = this.ambiente.armazenamento.getItem(CHAVE_PKCE);
    // Uso único: some mesmo se o callback estiver errado, para não dar segunda chance a um replay.
    this.ambiente.armazenamento.removeItem(CHAVE_PKCE);
    if (bruto === null) return undefined;
    try {
      const valor: unknown = JSON.parse(bruto);
      return ehPkceGuardado(valor) ? valor : undefined;
    } catch {
      return undefined;
    }
  }

  private lerTokens(): TokensGuardados | undefined {
    const bruto = this.ambiente.armazenamento.getItem(CHAVE_TOKENS);
    if (bruto === null) return undefined;
    try {
      const valor: unknown = JSON.parse(bruto);
      if (ehTokensGuardados(valor)) return valor;
    } catch {
      // cai no descarte abaixo
    }
    this.ambiente.armazenamento.removeItem(CHAVE_TOKENS);
    return undefined;
  }

  private guardarTokens(resposta: RespostaDeTokens): void {
    const tokens: TokensGuardados = {
      acesso: resposta.access_token,
      identidade: resposta.id_token,
      expiraEm: this.ambiente.agora() + resposta.expires_in * 1000,
    };
    this.ambiente.armazenamento.setItem(CHAVE_TOKENS, JSON.stringify(tokens));
    // A renovação não devolve um refresh token novo: mantém o que já temos.
    if (resposta.refresh_token !== undefined) this.refreshToken = resposta.refresh_token;
  }

  private limpar(): void {
    this.ambiente.armazenamento.removeItem(CHAVE_TOKENS);
    this.ambiente.armazenamento.removeItem(CHAVE_PKCE);
    this.refreshToken = undefined;
  }

  /** Uma única renovação por vez, mesmo com várias chamadas ao mesmo tempo. */
  private renovar(): Promise<true | FalhaDaTroca> {
    if (this.renovacaoEmAndamento === undefined) {
      this.renovacaoEmAndamento = this.executarRenovacao().finally(() => {
        this.renovacaoEmAndamento = undefined;
      });
    }
    return this.renovacaoEmAndamento;
  }

  private async executarRenovacao(): Promise<true | FalhaDaTroca> {
    const refresh = this.refreshToken;
    if (refresh === undefined) return "recusado";
    const resultado = await this.pedirTokens(
      new URLSearchParams({ grant_type: "refresh_token", client_id: this.config.clientId, refresh_token: refresh }),
    );
    if (resultado === "sem-rede") return "sem-rede";
    if (resultado === "recusado" || resultado === "resposta-invalida") return "recusado";
    this.guardarTokens(resultado);
    return true;
  }

  private async pedirTokens(corpo: URLSearchParams): Promise<RespostaDeTokens | FalhaDaTroca | "resposta-invalida"> {
    let resposta: Response;
    try {
      resposta = await this.ambiente.buscar(`https://${this.config.dominioLogin}/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: corpo.toString(),
        signal: AbortSignal.timeout(TIMEOUT_DO_COGNITO_MS),
      });
    } catch {
      return "sem-rede";
    }
    // 4xx = o Cognito entendeu e recusou (code usado/expirado, refresh revogado).
    // 5xx = problema do lado dele: trata como indisponível, não como sessão perdida.
    if (resposta.status >= 500) return "sem-rede";
    if (!resposta.ok) return "recusado";
    try {
      const json: unknown = await resposta.json();
      return ehRespostaDeTokens(json) ? json : "resposta-invalida";
    } catch {
      return "resposta-invalida";
    }
  }
}

/** O ambiente real do navegador. Fica fora da classe para os testes não precisarem dele. */
export function ambienteDoNavegador(): Ambiente {
  return {
    armazenamento: sessionStorage,
    buscar: (...args) => fetch(...args),
    agora: () => Date.now(),
    origem: window.location.origin,
    aleatorio: (n) => crypto.getRandomValues(new Uint8Array(n)),
    sha256: async (texto) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto))),
  };
}
