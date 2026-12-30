// @vitest-environment happy-dom
/**
 * O fluxo de entrada do backoffice ponta a ponta no navegador simulado: config → sessão → tela.
 * As regras finas (PKCE, state, renovação) já são testadas em `admin-sessao.test.ts`; aqui
 * confere-se que a tela as usa e mostra o que o admin precisa ver.
 */
import type { ResumoAdminDaCasa } from "@recanto/shared";
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";

const CONFIG = { dominioLogin: "recanto-paraiso-dev.auth.sa-east-1.amazoncognito.com", clientId: "cliente123abc" };

let raiz: HTMLElement;
let ir: ReturnType<typeof vi.fn>;
const texto = () => raiz.textContent ?? "";

function jwt(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64(payload)}.x`;
}

function guardarSessao(grupos: string[]): void {
  sessionStorage.setItem(
    "recanto.admin.tokens",
    JSON.stringify({
      acesso: jwt({ "cognito:groups": grupos }),
      identidade: jwt({ email: "dono@exemplo.test" }),
      expiraEm: Date.now() + 3_600_000,
    }),
  );
}

const CASA: ResumoAdminDaCasa = {
  casaId: "01HQAAAAAAAAAAAAAAAAAAAAAA",
  slug: "casa-do-lago",
  nome: "Casa do Lago",
  status: "RASCUNHO",
  ordem: 10,
  destaque: true,
  capacidadeMaxima: 8,
  totalFotos: 0,
  publicacaoPendente: false,
  temPrecos: false,
  completa: false,
  reservasAtivas: 0,
  atualizadoEm: "2026-10-11T18:04:00-03:00",
};

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status });
}

/** Roteia o `fetch` falso pelo caminho: config, API de admin, token do Cognito. */
function simularRede(opcoes: { casas?: ResumoAdminDaCasa[]; statusDasCasas?: number } = {}) {
  const chamadas: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL) => {
      const url = String(entrada);
      chamadas.push(url);
      if (url === "/admin/config.json") return resposta(CONFIG);
      if (url === "/api/admin/casas") {
        return resposta(
          opcoes.statusDasCasas === undefined || opcoes.statusDasCasas === 200
            ? { casas: opcoes.casas ?? [] }
            : { erro: "X", mensagem: "m", detalhes: {} },
          opcoes.statusDasCasas ?? 200,
        );
      }
      return resposta({}, 500);
    }),
  );
  return chamadas;
}

async function montarEEsperar(caminho: string, aguardar: () => boolean): Promise<void> {
  window.history.replaceState(null, "", caminho);
  render(h(AppAdmin, {}), raiz);
  const limite = Date.now() + 2000;
  while (!aguardar()) {
    if (Date.now() > limite) throw new Error(`Tela não chegou ao estado esperado. Texto atual: "${texto()}"`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

beforeEach(() => {
  sessionStorage.clear();
  raiz = document.createElement("div");
  document.body.append(raiz);
  // A troca de página não acontece no teste: só registramos para onde iria.
  ir = vi.fn();
  vi.spyOn(window.location, "assign").mockImplementation(ir as never);
});

afterEach(() => {
  render(null, raiz);
  raiz.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("entrada no backoffice", () => {
  it("sem sessão: vai para a Hosted UI (code + PKCE) e guarda a rota pedida", async () => {
    simularRede();
    await montarEEsperar("/admin/casas", () => ir.mock.calls.length > 0);

    const url = new URL(String(ir.mock.calls[0]?.[0]));
    expect(url.host).toBe(CONFIG.dominioLogin);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    // A6: depois do login volta para a rota que o admin pediu, não para a home.
    expect(JSON.parse(sessionStorage.getItem("recanto.admin.pkce") ?? "{}")).toMatchObject({ destino: "/admin/casas" });
  });

  it("com sessão de admin: mostra a lista de casas", async () => {
    guardarSessao(["admin"]);
    simularRede({ casas: [CASA] });
    await montarEEsperar("/admin/casas", () => texto().includes("Casa do Lago"));

    expect(texto()).toContain("dono@exemplo.test");
    expect(texto()).toContain("Rascunho");
    expect(texto()).toContain("Para ativar: sem fotos, sem preços válidos.");
    expect(ir).not.toHaveBeenCalled();
  });

  it("/admin sozinho abre o dashboard", async () => {
    guardarSessao(["admin"]);
    simularRede({ casas: [CASA] });
    await montarEEsperar("/admin", () => raiz.querySelector("#titulo-painel") !== null);
    expect(window.location.pathname).toBe("/admin");
  });

  it("lista vazia explica, não deixa a tela em branco", async () => {
    guardarSessao(["admin"]);
    simularRede({ casas: [] });
    await montarEEsperar("/admin/casas", () => texto().includes("Nenhuma casa cadastrada"));
  });

  it("E2: usuário fora do grupo admin vê a explicação e não chama a API", async () => {
    guardarSessao(["outro"]);
    const chamadas = simularRede();
    await montarEEsperar("/admin/casas", () => texto().includes("não tem permissão"));
    expect(chamadas).not.toContain("/api/admin/casas");
  });

  it("falha na API: erro acionável com 'Tentar novamente'", async () => {
    guardarSessao(["admin"]);
    simularRede({ statusDasCasas: 500 });
    await montarEEsperar("/admin/casas", () => texto().includes("Tentar novamente"));
    expect(texto()).toContain("servidor");
  });

  it("E3: callback com state que não confere NÃO troca o code e mostra o erro", async () => {
    const chamadas = simularRede();
    sessionStorage.setItem("recanto.admin.pkce", JSON.stringify({ verificador: "v", state: "certo", destino: "/admin" }));
    await montarEEsperar("/admin/callback?code=abc&state=errado", () => texto().includes("Não foi possível concluir o login"));
    expect(chamadas.some((u) => u.includes("/oauth2/token"))).toBe(false);
  });

  it("sem /admin/config.json: erro claro, sem ir ao login", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => resposta({}, 404)));
    await montarEEsperar("/admin/casas", () => texto().includes("configuração de acesso"));
    expect(ir).not.toHaveBeenCalled();
  });

  it("rota desconhecida do admin explica e oferece o caminho de volta", async () => {
    guardarSessao(["admin"]);
    simularRede();
    await montarEEsperar("/admin/nada", () => texto().includes("Página não encontrada"));
  });
});
