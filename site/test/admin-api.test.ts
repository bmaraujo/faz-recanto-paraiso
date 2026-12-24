/**
 * Cliente da API de admin: o token, a renovação num 401 e a classificação dos erros que a
 * tela precisa explicar (docs/03-tecnico/11-frontend.md, "Tratamento de erro padronizado").
 */
import { describe, expect, it, vi } from "vitest";

import { ClienteAdmin, codigoDoErro, ErroAdmin, mensagemDoErro } from "../src/lib/admin/apiAdmin";
import type { ResultadoToken } from "../src/lib/admin/sessao";

function resposta(status: number, corpo: unknown = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
}

function montar(tokens: ResultadoToken[] = [{ tipo: "ok", token: "tok-1" }]) {
  const buscar = vi.fn<typeof fetch>();
  const obterToken = vi.fn<() => Promise<ResultadoToken>>().mockResolvedValue(tokens[0] ?? { tipo: "sem-sessao" });
  const renovarAgora = vi.fn<() => Promise<ResultadoToken>>().mockResolvedValue(tokens[1] ?? { tipo: "sem-sessao" });
  const cliente = new ClienteAdmin({ obterToken, renovarAgora }, buscar);
  return { cliente, buscar, obterToken, renovarAgora };
}

async function falha(promessa: Promise<unknown>): Promise<ErroAdmin> {
  try {
    await promessa;
  } catch (erro) {
    expect(erro).toBeInstanceOf(ErroAdmin);
    return erro as ErroAdmin;
  }
  throw new Error("Esperava uma falha, mas a chamada deu certo.");
}

describe("listarCasas", () => {
  it("chama GET /api/admin/casas com o token e devolve a lista", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casas: [{ casaId: "01A", nome: "Casa do Lago" }] }));

    const casas = await cliente.listarCasas();

    expect(casas).toEqual([{ casaId: "01A", nome: "Casa do Lago" }]);
    const [url, init] = buscar.mock.calls[0] ?? [];
    expect(url).toBe("/api/admin/casas");
    expect(init?.method).toBe("GET");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer tok-1");
  });

  it("resposta fora do formato vira erro de servidor, não quebra a tela", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { outra: "coisa" }));
    expect((await falha(cliente.listarCasas())).tipo).toBe("SERVIDOR");
  });
});

describe("autenticação", () => {
  it("sem sessão: nem chama a API, pede novo login", async () => {
    const { cliente, buscar } = montar([{ tipo: "sem-sessao" }]);
    expect((await falha(cliente.listarCasas())).tipo).toBe("SESSAO_EXPIRADA");
    expect(buscar).not.toHaveBeenCalled();
  });

  it("sem conexão para renovar o token: avisa que está sem conexão", async () => {
    const { cliente, buscar } = montar([{ tipo: "sem-conexao" }]);
    expect((await falha(cliente.listarCasas())).tipo).toBe("SEM_CONEXAO");
    expect(buscar).not.toHaveBeenCalled();
  });

  it("401: renova o token e repete a chamada UMA vez", async () => {
    const { cliente, buscar, renovarAgora } = montar([{ tipo: "ok", token: "velho" }, { tipo: "ok", token: "novo" }]);
    buscar.mockResolvedValueOnce(resposta(401)).mockResolvedValueOnce(resposta(200, { casas: [] }));

    expect(await cliente.listarCasas()).toEqual([]);

    expect(renovarAgora).toHaveBeenCalledTimes(1);
    expect(buscar).toHaveBeenCalledTimes(2);
    expect((buscar.mock.calls[1]?.[1]?.headers as Record<string, string>).authorization).toBe("Bearer novo");
  });

  it("401 de novo depois de renovar: sessão expirada, sem laço de tentativas", async () => {
    const { cliente, buscar } = montar([{ tipo: "ok", token: "a" }, { tipo: "ok", token: "b" }]);
    buscar.mockResolvedValue(resposta(401));
    expect((await falha(cliente.listarCasas())).tipo).toBe("SESSAO_EXPIRADA");
    expect(buscar).toHaveBeenCalledTimes(2);
  });

  it("401 e a renovação falha: sessão expirada", async () => {
    const { cliente, buscar } = montar([{ tipo: "ok", token: "a" }, { tipo: "sem-sessao" }]);
    buscar.mockResolvedValueOnce(resposta(401));
    expect((await falha(cliente.listarCasas())).tipo).toBe("SESSAO_EXPIRADA");
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it("401 e sem rede para renovar: sem conexão (a sessão não foi perdida)", async () => {
    const { cliente, buscar } = montar([{ tipo: "ok", token: "a" }, { tipo: "sem-conexao" }]);
    buscar.mockResolvedValueOnce(resposta(401));
    expect((await falha(cliente.listarCasas())).tipo).toBe("SEM_CONEXAO");
  });
});

describe("classificação dos erros", () => {
  it.each([
    [403, "SEM_PERMISSAO"],
    [404, "NAO_ENCONTRADO"],
    [409, "CONFLITO"],
    [400, "VALIDACAO"],
    [422, "VALIDACAO"],
    [429, "LIMITE"],
    [500, "SERVIDOR"],
    [502, "SERVIDOR"],
  ] as const)("HTTP %i vira %s", async (status, tipo) => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(status, { erro: "X", mensagem: "Texto do servidor.", detalhes: {} }));
    const erro = await falha(cliente.listarCasas());
    expect(erro.tipo).toBe(tipo);
    expect(erro.status).toBe(status);
  });

  it("409 e 422 guardam o corpo, para a tela explicar o que mudou", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(
      resposta(409, { erro: "CONFLITO_VERSAO", mensagem: "Esta casa foi alterada em outra aba.", detalhes: {} }),
    );
    const erro = await falha(cliente.listarCasas());
    expect(erro.corpo?.erro).toBe("CONFLITO_VERSAO");
    expect(mensagemDoErro(erro)).toBe("Esta casa foi alterada em outra aba.");
  });

  it("erro de rede e timeout são diferentes", async () => {
    const a = montar();
    a.buscar.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect((await falha(a.cliente.listarCasas())).tipo).toBe("SEM_CONEXAO");

    const b = montar();
    b.buscar.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    expect((await falha(b.cliente.listarCasas())).tipo).toBe("TIMEOUT");
  });

  it("corpo de erro ilegível não derruba a classificação", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 502 }));
    const erro = await falha(cliente.listarCasas());
    expect(erro.tipo).toBe("SERVIDOR");
    expect(erro.corpo).toBeUndefined();
  });
});

describe("mensagemDoErro (acionável: diz o que houve e o que fazer)", () => {
  it.each([
    ["SESSAO_EXPIRADA", /sessão expirou/i],
    ["SEM_PERMISSAO", /não tem permissão/i],
    ["SEM_CONEXAO", /conectar|internet/i],
    ["TIMEOUT", /demorou/i],
    ["LIMITE", /muitas tentativas/i],
    ["SERVIDOR", /servidor/i],
    ["NAO_ENCONTRADO", /não encontr/i],
  ] as const)("%s", (tipo, padrao) => {
    expect(mensagemDoErro(new ErroAdmin(tipo))).toMatch(padrao);
  });

  it("nunca devolve 'erro inesperado' para algo desconhecido", () => {
    expect(mensagemDoErro(new Error("x"))).not.toMatch(/inesperado/i);
    expect(mensagemDoErro(undefined)).toMatch(/tente novamente/i);
  });
});

describe("casa (UC-A02)", () => {
  const ID = "01HQAAAAAAAAAAAAAAAAAAAAAA";
  const entrada = { nome: "Casa do Lago" } as never;

  function ultima(buscar: ReturnType<typeof montar>["buscar"]) {
    const [url, init] = buscar.mock.calls.at(-1) ?? [];
    return { url, metodo: init?.method, corpo: init?.body === undefined ? undefined : JSON.parse(String(init.body)) };
  }

  it("obterCasa: GET na casa", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casaId: ID }));
    expect(await cliente.obterCasa(ID)).toEqual({ casaId: ID });
    expect(ultima(buscar)).toMatchObject({ url: `/api/admin/casas/${ID}`, metodo: "GET" });
  });

  it("criarCasa: POST com o corpo da casa", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(201, { casaId: ID }));
    await cliente.criarCasa(entrada);
    expect(ultima(buscar)).toEqual({ url: "/api/admin/casas", metodo: "POST", corpo: { nome: "Casa do Lago" } });
  });

  it("atualizarCasa: PUT com a versão que o admin leu (E9)", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casaId: ID }));
    await cliente.atualizarCasa(ID, entrada, 7);
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}`, metodo: "PUT", corpo: { nome: "Casa do Lago", versao: 7 } });
  });

  it("alterarStatusDaCasa: POST em /status com o destino", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casaId: ID }));
    await cliente.alterarStatusDaCasa(ID, "ATIVA");
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}/status`, metodo: "POST", corpo: { status: "ATIVA" } });
  });

  it("excluirCasa: DELETE, sem corpo", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casaId: ID }));
    await cliente.excluirCasa(ID);
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}`, metodo: "DELETE", corpo: undefined });
  });

  it("o identificador vai codificado no caminho (nunca abre outra rota)", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, {}));
    await cliente.obterCasa("../../x?y=1");
    expect(ultima(buscar).url).toBe("/api/admin/casas/..%2F..%2Fx%3Fy%3D1");
  });

  it("codigoDoErro devolve o código de regra do servidor", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(409, { erro: "SLUG_EM_USO", mensagem: "Este endereço já está em uso.", detalhes: {} }));
    const erro = await falha(cliente.criarCasa(entrada));
    expect(erro.tipo).toBe("CONFLITO");
    expect(codigoDoErro(erro)).toBe("SLUG_EM_USO");
    expect(codigoDoErro(new Error("x"))).toBeUndefined();
  });
});
