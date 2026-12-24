/**
 * `/admin/config.json` diz à SPA qual Hosted UI usar. Se um arquivo adulterado conseguisse
 * apontar para outro domínio, o admin digitaria a senha num site falso, então o formato é validado.
 */
import { describe, expect, it, vi } from "vitest";

import { ErroDeConfig, carregarConfigAdmin, validarConfigAdmin } from "../src/lib/admin/config";

const VALIDA = { dominioLogin: "recanto-paraiso-dev.auth.sa-east-1.amazoncognito.com", clientId: "3abc9defghijklmn0pqrstuvw1" };

function resposta(corpo: unknown, status = 200): Response {
  return new Response(typeof corpo === "string" ? corpo : JSON.stringify(corpo), { status });
}

describe("validarConfigAdmin", () => {
  it("aceita a configuração correta", () => {
    expect(validarConfigAdmin(VALIDA)).toEqual(VALIDA);
  });

  it.each([
    ["domínio de outro site", { ...VALIDA, dominioLogin: "evil.example.com" }],
    ["domínio parecido (sufixo)", { ...VALIDA, dominioLogin: "x.auth.sa-east-1.amazoncognito.com.evil.com" }],
    ["domínio com esquema", { ...VALIDA, dominioLogin: "https://x.auth.sa-east-1.amazoncognito.com" }],
    ["domínio com caminho", { ...VALIDA, dominioLogin: "x.auth.sa-east-1.amazoncognito.com/oauth2" }],
    ["domínio com porta", { ...VALIDA, dominioLogin: "x.auth.sa-east-1.amazoncognito.com:8443" }],
    ["domínio com credenciais", { ...VALIDA, dominioLogin: "user@x.auth.sa-east-1.amazoncognito.com" }],
    ["domínio vazio", { ...VALIDA, dominioLogin: "" }],
    ["clientId com símbolos", { ...VALIDA, clientId: "abc&redirect_uri=https://evil" }],
    ["clientId vazio", { ...VALIDA, clientId: "" }],
    ["clientId ausente", { dominioLogin: VALIDA.dominioLogin }],
    ["não é objeto", "texto"],
    ["nulo", null],
  ])("recusa: %s", (_nome, entrada) => {
    expect(() => validarConfigAdmin(entrada)).toThrow(ErroDeConfig);
  });

  it("ignora campos extras em vez de repassá-los", () => {
    expect(validarConfigAdmin({ ...VALIDA, extra: "<script>" })).toEqual(VALIDA);
  });
});

describe("carregarConfigAdmin", () => {
  it("busca /admin/config.json sem cache", async () => {
    const buscar = vi.fn<typeof fetch>().mockResolvedValueOnce(resposta(VALIDA));
    expect(await carregarConfigAdmin(buscar)).toEqual(VALIDA);
    const [url, init] = buscar.mock.calls[0] ?? [];
    expect(url).toBe("/admin/config.json");
    expect(init?.cache).toBe("no-store");
  });

  it("arquivo ausente (404) ou fora do ar vira erro claro", async () => {
    await expect(carregarConfigAdmin(vi.fn<typeof fetch>().mockResolvedValueOnce(resposta("", 404)))).rejects.toBeInstanceOf(ErroDeConfig);
    await expect(carregarConfigAdmin(vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError("x")))).rejects.toBeInstanceOf(ErroDeConfig);
  });

  it("JSON inválido vira erro claro", async () => {
    await expect(carregarConfigAdmin(vi.fn<typeof fetch>().mockResolvedValueOnce(resposta("<html>")))).rejects.toBeInstanceOf(ErroDeConfig);
  });

  it("o SPA não cai no index.html quando o arquivo falta (resposta HTML não é config)", async () => {
    // Sem a regra de arquivo, o CloudFront devolveria a página do admin no lugar do JSON.
    await expect(carregarConfigAdmin(vi.fn<typeof fetch>().mockResolvedValueOnce(resposta("<!doctype html><html></html>")))).rejects.toBeInstanceOf(ErroDeConfig);
  });
});
