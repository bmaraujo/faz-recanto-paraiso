import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ErroApi,
  cancelarSolicitacao,
  consultarFila,
  consultarSolicitacao,
  criarSolicitacao,
  entrarNaFila,
  listarCasas,
  obterCasa,
  obterConfigPublica,
  reiniciarCacheDaConfig,
  sairDaFila,
} from "../src/lib/api";

function responder(corpo: unknown, status = 200) {
  return vi.fn().mockResolvedValue(new Response(JSON.stringify(corpo), { status }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  reiniciarCacheDaConfig();
});

describe("cliente da API", () => {
  it("lista as casas", async () => {
    vi.stubGlobal("fetch", responder({ casas: [{ slug: "a" }] }));
    expect(await listarCasas()).toEqual([{ slug: "a" }]);
  });

  it("codifica o slug para não alterar o caminho", async () => {
    const fetchFalso = responder({});
    vi.stubGlobal("fetch", fetchFalso);
    await obterCasa("a/../b?x=1");
    expect(fetchFalso.mock.calls[0]?.[0]).toBe("/api/casas/a%2F..%2Fb%3Fx%3D1");
  });

  it("classifica 404 e 500", async () => {
    vi.stubGlobal("fetch", responder({}, 404));
    await expect(obterCasa("x")).rejects.toMatchObject({ tipo: "NAO_ENCONTRADO" });
    vi.stubGlobal("fetch", responder({}, 500));
    await expect(obterCasa("x")).rejects.toMatchObject({ tipo: "SERVIDOR" });
  });

  it("classifica falha de rede e timeout", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("falhou")));
    await expect(listarCasas()).rejects.toMatchObject({ tipo: "REDE" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new DOMException("t", "TimeoutError")));
    await expect(listarCasas()).rejects.toMatchObject({ tipo: "TIMEOUT" });
  });

  it("resposta que não é JSON vira erro de servidor", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>", { status: 200 })));
    await expect(listarCasas()).rejects.toBeInstanceOf(ErroApi);
  });

  it("a config é pedida uma vez só, e a falha não fica em cache", async () => {
    const ok = responder({ whatsapp: "+5535999999999" });
    vi.stubGlobal("fetch", ok);
    await Promise.all([obterConfigPublica(), obterConfigPublica()]);
    expect(ok).toHaveBeenCalledTimes(1);

    reiniciarCacheDaConfig();
    vi.stubGlobal("fetch", responder({}, 500));
    await expect(obterConfigPublica()).rejects.toBeInstanceOf(ErroApi);
    vi.stubGlobal("fetch", responder({ whatsapp: "x" }));
    await expect(obterConfigPublica()).resolves.toEqual({ whatsapp: "x" });
  });
});

/** Uma `Response` só pode ser lida uma vez: para várias chamadas, cada uma recebe a sua. */
function responderSempre(corpo: unknown, status = 200) {
  return vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(corpo), { status })));
}

describe("pedido pelo WhatsApp e fila", () => {
  const DADOS = {
    casaId: "01HQCASA000000000000000001", checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7,
    nome: "Maria Silva", email: "maria@exemplo.com", telefone: "+5511999999999", _hp: "", _t: 5000,
  };

  it("cria a solicitação com POST e o corpo no formato do contrato", async () => {
    const f = responder({ reservaId: "R1", token: "t" }, 201);
    vi.stubGlobal("fetch", f);
    await criarSolicitacao({ ...DADOS, canal: "WHATSAPP", aceiteTermos: true });
    const [caminho, opcoes] = f.mock.calls[0] as [string, RequestInit];
    expect(caminho).toBe("/api/solicitacoes");
    expect(opcoes.method).toBe("POST");
    expect(JSON.parse(opcoes.body as string)).toMatchObject({ canal: "WHATSAPP", aceiteTermos: true, nome: "Maria Silva" });
  });

  it("entra na fila em /api/fila", async () => {
    const f = responder({ esperaId: "E1", token: "t" }, 201);
    vi.stubGlobal("fetch", f);
    await entrarNaFila({ ...DADOS, aceiteAviso: true, aceitePrivacidade: true });
    expect(f.mock.calls[0]?.[0]).toBe("/api/fila");
  });

  it("o token vai na querystring e o id é codificado", async () => {
    const f = responderSempre({});
    vi.stubGlobal("fetch", f);
    await consultarSolicitacao("a/b", "tok-en_1");
    await consultarFila("E1", "x y");
    expect(f.mock.calls[0]?.[0]).toBe("/api/solicitacoes/a%2Fb?t=tok-en_1");
    expect(f.mock.calls[1]?.[0]).toBe("/api/fila/E1?t=x+y");
  });

  it("cancelar e sair da fila são POST com o token na querystring", async () => {
    const f = responderSempre({});
    vi.stubGlobal("fetch", f);
    await cancelarSolicitacao("R1", "tok");
    await sairDaFila("E1", "tok");
    for (const [, opcoes] of f.mock.calls as [string, RequestInit][]) expect(opcoes.method).toBe("POST");
    expect(f.mock.calls[0]?.[0]).toBe("/api/solicitacoes/R1/cancelar?t=tok");
    expect(f.mock.calls[1]?.[0]).toBe("/api/fila/E1/cancelar?t=tok");
  });

  it.each([400, 409, 422, 429])("o status %i é erro de regra e traz a mensagem do servidor", async (status) => {
    vi.stubGlobal("fetch", responder({ erro: "X", mensagem: "Explicação", detalhes: {} }, status));
    await expect(criarSolicitacao({ ...DADOS, canal: "SITE", aceiteTermos: true })).rejects.toMatchObject({
      tipo: "REGRA",
      corpo: { mensagem: "Explicação" },
    });
  });

  it("404 e 500 continuam como antes", async () => {
    vi.stubGlobal("fetch", responder({}, 404));
    await expect(consultarFila("E1", "t")).rejects.toMatchObject({ tipo: "NAO_ENCONTRADO" });
    vi.stubGlobal("fetch", responder({}, 500));
    await expect(consultarFila("E1", "t")).rejects.toMatchObject({ tipo: "SERVIDOR" });
  });
});
