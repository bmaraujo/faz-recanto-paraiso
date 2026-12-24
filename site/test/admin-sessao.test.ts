/**
 * Login do backoffice (UC-A01): Authorization Code + PKCE contra a Hosted UI do Cognito.
 * É a parte de segurança das telas de admin: um erro aqui abre o backoffice.
 */
import { createHash, webcrypto } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type Ambiente,
  ErroLogin,
  Sessao,
  destinoSeguro,
} from "../src/lib/admin/sessao";

const CONFIG = { dominioLogin: "recanto-paraiso-dev.auth.sa-east-1.amazoncognito.com", clientId: "cliente123" };
const ORIGEM = "https://site.exemplo.test";
const AGORA_INICIAL = 1_800_000_000_000; // ms

function base64url(texto: string): string {
  return Buffer.from(texto).toString("base64url");
}

/** JWT de teste (sem assinatura válida: o cliente só LÊ o payload; quem verifica é o servidor). */
function jwt(payload: Record<string, unknown>): string {
  return `${base64url(JSON.stringify({ alg: "none" }))}.${base64url(JSON.stringify(payload))}.assinatura`;
}

function armazenamentoFalso() {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (chave: string) => dados.get(chave) ?? null,
    setItem: (chave: string, valor: string) => void dados.set(chave, valor),
    removeItem: (chave: string) => void dados.delete(chave),
  };
}

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
}

function tokensDoServidor(opcoes: { expiraEmSegundos?: number; refresh?: string | null; grupos?: string[] } = {}) {
  const { expiraEmSegundos = 3600, refresh = "refresh-secreto", grupos = ["admin"] } = opcoes;
  return {
    access_token: jwt({ "cognito:groups": grupos, token_use: "access" }),
    id_token: jwt({ email: "dono@exemplo.test", token_use: "id" }),
    expires_in: expiraEmSegundos,
    ...(refresh === null ? {} : { refresh_token: refresh }),
  };
}

function montar() {
  const armazenamento = armazenamentoFalso();
  const buscar = vi.fn<typeof fetch>();
  let agora = AGORA_INICIAL;
  const ambiente: Ambiente = {
    armazenamento,
    buscar,
    agora: () => agora,
    origem: ORIGEM,
    aleatorio: (n) => webcrypto.getRandomValues(new Uint8Array(n)),
    sha256: async (texto) => new Uint8Array(createHash("sha256").update(texto).digest()),
  };
  return {
    armazenamento,
    buscar,
    avancar: (ms: number) => void (agora += ms),
    criar: () => new Sessao(CONFIG, ambiente),
    sessao: new Sessao(CONFIG, ambiente),
  };
}

/** Faz o login completo e devolve a sessão autenticada. */
async function autenticar(opcoes: Parameters<typeof tokensDoServidor>[0] = {}) {
  const ctx = montar();
  const url = new URL(await ctx.sessao.iniciarLogin("/admin"));
  ctx.buscar.mockResolvedValueOnce(respostaJson(tokensDoServidor(opcoes)));
  await ctx.sessao.concluirLogin(`?code=codigo-ok&state=${url.searchParams.get("state") ?? ""}`);
  ctx.buscar.mockClear();
  return ctx;
}

describe("destinoSeguro (impede open redirect depois do login)", () => {
  it.each([
    ["/admin", "/admin"],
    ["/admin/casas", "/admin/casas"],
    ["/admin/casas/01HQABC", "/admin/casas/01HQABC"],
    ["/admin/reservas?filtro=pendentes", "/admin/reservas?filtro=pendentes"],
  ])("aceita %s", (entrada, esperado) => {
    expect(destinoSeguro(entrada)).toBe(esperado);
  });

  it.each([
    "//evil.example",
    "https://evil.example/admin",
    "http://evil.example",
    "javascript:alert(1)",
    "/outra-pagina",
    "/administrador",
    "/admin/../segredo",
    "/admin\\evil",
    "/admin/callback",
    "/admin/callback?code=1",
    "",
    "admin",
  ])("troca %j por /admin", (entrada) => {
    expect(destinoSeguro(entrada)).toBe("/admin");
  });

  it("trata valor que não é texto como inseguro", () => {
    expect(destinoSeguro(undefined)).toBe("/admin");
    expect(destinoSeguro(null)).toBe("/admin");
  });
});

describe("iniciarLogin", () => {
  it("monta a URL da Hosted UI com Authorization Code + PKCE (S256)", async () => {
    const { sessao, armazenamento } = montar();
    const url = new URL(await sessao.iniciarLogin("/admin/casas"));

    expect(url.origin).toBe(`https://${CONFIG.dominioLogin}`);
    expect(url.pathname).toBe("/oauth2/authorize");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe(CONFIG.clientId);
    expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGEM}/admin/callback`);
    expect(url.searchParams.get("scope")).toBe("openid email");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");

    // O challenge é o SHA-256 do verifier guardado - é o que prova ao Cognito, na troca
    // do code, que quem pede os tokens é quem iniciou o login.
    const guardado = JSON.parse([...armazenamento.dados.values()][0] ?? "{}") as { verificador: string };
    const esperado = createHash("sha256").update(guardado.verificador).digest("base64url");
    expect(url.searchParams.get("code_challenge")).toBe(esperado);
    expect(guardado.verificador.length).toBeGreaterThanOrEqual(43); // RFC 7636: 43 a 128 caracteres
  });

  it("nunca usa o fluxo implícito (token na URL)", async () => {
    const url = new URL(await montar().sessao.iniciarLogin("/admin"));
    expect(url.searchParams.get("response_type")).not.toBe("token");
    expect(url.search).not.toContain("access_token");
  });

  it("gera state e verifier novos a cada login", async () => {
    const ctx = montar();
    const a = new URL(await ctx.sessao.iniciarLogin("/admin"));
    const b = new URL(await ctx.sessao.iniciarLogin("/admin"));
    expect(a.searchParams.get("state")).not.toBe(b.searchParams.get("state"));
    expect(a.searchParams.get("code_challenge")).not.toBe(b.searchParams.get("code_challenge"));
  });
});

describe("concluirLogin", () => {
  let ctx: ReturnType<typeof montar>;
  let state: string;

  beforeEach(async () => {
    ctx = montar();
    const url = new URL(await ctx.sessao.iniciarLogin("/admin/casas/01HQABC"));
    state = url.searchParams.get("state") ?? "";
  });

  it("troca o code pelos tokens e volta para a rota que o admin pediu (A6)", async () => {
    ctx.buscar.mockResolvedValueOnce(respostaJson(tokensDoServidor()));
    const { destino } = await ctx.sessao.concluirLogin(`?code=abc&state=${state}`);

    expect(destino).toBe("/admin/casas/01HQABC");
    const [url, init] = ctx.buscar.mock.calls[0] ?? [];
    expect(String(url)).toBe(`https://${CONFIG.dominioLogin}/oauth2/token`);
    expect(init?.method).toBe("POST");
    const corpo = new URLSearchParams(String(init?.body));
    expect(corpo.get("grant_type")).toBe("authorization_code");
    expect(corpo.get("code")).toBe("abc");
    expect(corpo.get("client_id")).toBe(CONFIG.clientId);
    expect(corpo.get("redirect_uri")).toBe(`${ORIGEM}/admin/callback`);
    expect(corpo.get("code_verifier")).toBeTruthy();
    // Sem client_secret: o App Client de SPA não tem segredo (e PKCE substitui isso).
    expect(corpo.has("client_secret")).toBe(false);
  });

  it("E3: state diferente NÃO troca o code e descarta o login em andamento", async () => {
    await expect(ctx.sessao.concluirLogin("?code=abc&state=outro")).rejects.toMatchObject({
      tipo: "ESTADO_INVALIDO",
    });
    expect(ctx.buscar).not.toHaveBeenCalled();
    // O state é de uso único: o state certo, depois de um errado, também deixa de valer.
    await expect(ctx.sessao.concluirLogin(`?code=abc&state=${state}`)).rejects.toBeInstanceOf(ErroLogin);
    expect(ctx.buscar).not.toHaveBeenCalled();
  });

  it("E3: callback sem state, ou sem login iniciado, não troca o code", async () => {
    await expect(ctx.sessao.concluirLogin("?code=abc")).rejects.toMatchObject({ tipo: "ESTADO_INVALIDO" });
    const outra = montar();
    await expect(outra.sessao.concluirLogin(`?code=abc&state=${state}`)).rejects.toMatchObject({
      tipo: "ESTADO_INVALIDO",
    });
    expect(outra.buscar).not.toHaveBeenCalled();
  });

  it("o mesmo callback não funciona duas vezes (replay)", async () => {
    ctx.buscar.mockResolvedValue(respostaJson(tokensDoServidor()));
    await ctx.sessao.concluirLogin(`?code=abc&state=${state}`);
    await expect(ctx.sessao.concluirLogin(`?code=abc&state=${state}`)).rejects.toMatchObject({
      tipo: "ESTADO_INVALIDO",
    });
    expect(ctx.buscar).toHaveBeenCalledTimes(1);
  });

  it("o usuário negou ou a Hosted UI devolveu erro: não troca nada", async () => {
    await expect(ctx.sessao.concluirLogin(`?error=access_denied&state=${state}`)).rejects.toMatchObject({
      tipo: "NEGADO",
    });
    expect(ctx.buscar).not.toHaveBeenCalled();
  });

  it("E4: code inválido ou expirado", async () => {
    ctx.buscar.mockResolvedValueOnce(respostaJson({ error: "invalid_grant" }, 400));
    await expect(ctx.sessao.concluirLogin(`?code=velho&state=${state}`)).rejects.toMatchObject({
      tipo: "CODIGO_INVALIDO",
    });
    expect(ctx.sessao.estaAutenticado()).toBe(false);
  });

  it("E7: Cognito fora do ar ou sem rede", async () => {
    ctx.buscar.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(ctx.sessao.concluirLogin(`?code=abc&state=${state}`)).rejects.toMatchObject({
      tipo: "SERVICO_INDISPONIVEL",
    });
    ctx.buscar.mockClear();
  });

  it("resposta do Cognito sem os tokens esperados não autentica", async () => {
    ctx.buscar.mockResolvedValueOnce(respostaJson({ foo: "bar" }));
    await expect(ctx.sessao.concluirLogin(`?code=abc&state=${state}`)).rejects.toMatchObject({
      tipo: "SERVICO_INDISPONIVEL",
    });
    expect(ctx.sessao.estaAutenticado()).toBe(false);
  });

  it("o refresh token fica só em memória: nunca vai para o sessionStorage", async () => {
    ctx.buscar.mockResolvedValueOnce(respostaJson(tokensDoServidor({ refresh: "refresh-secreto" })));
    await ctx.sessao.concluirLogin(`?code=abc&state=${state}`);
    const tudo = [...ctx.armazenamento.dados.values()].join("|");
    expect(tudo).not.toContain("refresh-secreto");
    // O que PRECISA ficar é o access token (e o id token), para sobreviver a um recarregar.
    expect(ctx.armazenamento.dados.size).toBe(1);
    expect(ctx.sessao.estaAutenticado()).toBe(true);
  });
});

describe("obterToken", () => {
  it("devolve o token válido sem falar com o Cognito", async () => {
    const ctx = await autenticar();
    const r = await ctx.sessao.obterToken();
    expect(r.tipo).toBe("ok");
    expect(ctx.buscar).not.toHaveBeenCalled();
  });

  it("A2: renova em silêncio quando faltam menos de 5 minutos", async () => {
    const ctx = await autenticar({ expiraEmSegundos: 3600 });
    ctx.avancar(56 * 60 * 1000); // faltam 4 min
    const novo = tokensDoServidor({ refresh: null });
    ctx.buscar.mockResolvedValueOnce(respostaJson(novo));

    const r = await ctx.sessao.obterToken();

    expect(r).toEqual({ tipo: "ok", token: novo.access_token });
    const corpo = new URLSearchParams(String(ctx.buscar.mock.calls[0]?.[1]?.body));
    expect(corpo.get("grant_type")).toBe("refresh_token");
    expect(corpo.get("refresh_token")).toBe("refresh-secreto");
    expect(corpo.get("client_id")).toBe(CONFIG.clientId);
  });

  it("duas chamadas ao mesmo tempo fazem UMA renovação", async () => {
    const ctx = await autenticar();
    ctx.avancar(58 * 60 * 1000);
    ctx.buscar.mockResolvedValue(respostaJson(tokensDoServidor({ refresh: null })));
    await Promise.all([ctx.sessao.obterToken(), ctx.sessao.obterToken(), ctx.sessao.obterToken()]);
    expect(ctx.buscar).toHaveBeenCalledTimes(1);
  });

  it("refresh recusado (sessão acabou): limpa tudo e pede novo login", async () => {
    const ctx = await autenticar();
    ctx.avancar(58 * 60 * 1000);
    ctx.buscar.mockResolvedValueOnce(respostaJson({ error: "invalid_grant" }, 400));
    expect(await ctx.sessao.obterToken()).toEqual({ tipo: "sem-sessao" });
    expect(ctx.sessao.estaAutenticado()).toBe(false);
    expect(ctx.armazenamento.dados.size).toBe(0);
  });

  it("sem rede mas com token ainda válido: segue usando o token (não derruba o admin no sinal ruim)", async () => {
    const ctx = await autenticar();
    ctx.avancar(58 * 60 * 1000); // faltam 2 min: tenta renovar, mas ainda vale
    ctx.buscar.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect((await ctx.sessao.obterToken()).tipo).toBe("ok");
    expect(ctx.sessao.estaAutenticado()).toBe(true);
  });

  it("sem rede e com token vencido: avisa que está sem conexão, sem apagar a sessão", async () => {
    const ctx = await autenticar();
    ctx.avancar(61 * 60 * 1000);
    ctx.buscar.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await ctx.sessao.obterToken()).toEqual({ tipo: "sem-conexao" });
    // Quando a rede voltar, a mesma sessão ainda consegue renovar.
    ctx.buscar.mockResolvedValueOnce(respostaJson(tokensDoServidor({ refresh: null })));
    expect((await ctx.sessao.obterToken()).tipo).toBe("ok");
  });

  it("recarregar a página perde o refresh token: depois de vencer, pede novo login", async () => {
    const ctx = await autenticar();
    const aposRecarregar = ctx.criar(); // novo objeto, mesmo sessionStorage
    expect(aposRecarregar.estaAutenticado()).toBe(true); // o access token ainda vale
    ctx.avancar(61 * 60 * 1000);
    expect(await aposRecarregar.obterToken()).toEqual({ tipo: "sem-sessao" });
    expect(ctx.buscar).not.toHaveBeenCalled();
    expect(ctx.armazenamento.dados.size).toBe(0);
  });

  it("sem login nenhum, não há sessão", async () => {
    expect(await montar().sessao.obterToken()).toEqual({ tipo: "sem-sessao" });
  });

  it("dado corrompido no sessionStorage é descartado, não quebra a tela", async () => {
    const ctx = montar();
    ctx.armazenamento.setItem("recanto.admin.tokens", "{isso não é json");
    expect(ctx.sessao.estaAutenticado()).toBe(false);
    expect(await ctx.sessao.obterToken()).toEqual({ tipo: "sem-sessao" });
  });
});

describe("identidade", () => {
  it("lê e-mail e grupo dos tokens (só para exibir: quem autoriza é o servidor)", async () => {
    const ctx = await autenticar({ grupos: ["admin"] });
    expect(ctx.sessao.identidade()).toEqual({ email: "dono@exemplo.test", ehAdmin: true });
  });

  it("E2: usuário fora do grupo admin é reconhecido", async () => {
    const ctx = await autenticar({ grupos: ["outro"] });
    expect(ctx.sessao.identidade()?.ehAdmin).toBe(false);
  });

  it("sem login, não há identidade", () => {
    expect(montar().sessao.identidade()).toBeUndefined();
  });
});

describe("sair (A7)", () => {
  it("limpa a sessão e devolve a URL de logout do Cognito", async () => {
    const ctx = await autenticar();
    const url = new URL(ctx.sessao.sair());

    expect(ctx.sessao.estaAutenticado()).toBe(false);
    expect(ctx.armazenamento.dados.size).toBe(0);
    expect(url.origin).toBe(`https://${CONFIG.dominioLogin}`);
    expect(url.pathname).toBe("/logout");
    expect(url.searchParams.get("client_id")).toBe(CONFIG.clientId);
    expect(url.searchParams.get("logout_uri")).toBe(`${ORIGEM}/admin`);
  });

  it("depois de sair, o refresh token em memória também some", async () => {
    const ctx = await autenticar();
    ctx.sessao.sair();
    ctx.avancar(58 * 60 * 1000);
    expect(await ctx.sessao.obterToken()).toEqual({ tipo: "sem-sessao" });
    expect(ctx.buscar).not.toHaveBeenCalled();
  });
});
