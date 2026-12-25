import { describe, expect, it } from "vitest";

import { gerarToken, hashDoEmail, hashDoToken, tokenConfere } from "../../../src/lib/token";

describe("token de acesso", () => {
  it("tem 43 caracteres base64url e nunca se repete", () => {
    const tokens = new Set(Array.from({ length: 200 }, gerarToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("confere o token certo e recusa o errado", () => {
    const token = gerarToken();
    const hash = hashDoToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenConfere(token, hash)).toBe(true);
    expect(tokenConfere(gerarToken(), hash)).toBe(false);
    expect(tokenConfere("", hash)).toBe(false);
  });

  it("hash guardado malformado nunca confere (e não lança)", () => {
    expect(tokenConfere(gerarToken(), "")).toBe(false);
    expect(tokenConfere(gerarToken(), "zz")).toBe(false);
  });

  it("o hash do e-mail é estável e não contém o e-mail", () => {
    expect(hashDoEmail("a@b.com")).toBe(hashDoEmail("a@b.com"));
    expect(hashDoEmail("a@b.com")).not.toContain("a@b.com");
    expect(hashDoEmail("a@b.com")).not.toBe(hashDoEmail("c@b.com"));
  });
});
