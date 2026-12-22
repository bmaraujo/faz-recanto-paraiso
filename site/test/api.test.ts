import { afterEach, describe, expect, it, vi } from "vitest";

import { ErroApi, listarCasas, obterCasa, obterConfigPublica, reiniciarCacheDaConfig } from "../src/lib/api";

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
