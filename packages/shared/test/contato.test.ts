import { describe, expect, it } from "vitest";

import { formatarTelefoneBr, normalizarEmail, normalizarNome, normalizarTelefone } from "../src/dominio/contato";

describe("normalizarTelefone", () => {
  it.each([
    ["(11) 99999-9999", "+5511999999999"],
    ["11999999999", "+5511999999999"],
    ["11 3333-4444", "+551133334444"],
    ["5511999999999", "+5511999999999"],
    ["+55 11 99999-9999", "+5511999999999"],
    ["  +5511999999999  ", "+5511999999999"],
    ["+351 912 345 678", "+351912345678"],
  ])("%s → %s", (entrada, esperado) => {
    expect(normalizarTelefone(entrada)).toBe(esperado);
  });

  it.each([
    "",
    "   ",
    "abc",
    "99999-9999", // sem DDD: 9 dígitos
    "123",
    "551199999999999999", // 18 dígitos
    "+0123456789",
    "+1234567", // 7 dígitos
    "+1234567890123456", // 16 dígitos
  ])("recusa %j quando não dá para ter certeza", (entrada) => {
    expect(normalizarTelefone(entrada)).toBeUndefined();
  });

  it("10 dígitos que começam com 55 são DDD 55 (RS), não o código do Brasil", () => {
    expect(normalizarTelefone("5599999999")).toBe("+555599999999");
  });

  it("12 ou 13 dígitos que não começam com 55 e sem + não são adivinhados", () => {
    expect(normalizarTelefone("441234567890")).toBeUndefined();
  });

  it("o limite inferior (8 dígitos) e o superior (15) com +", () => {
    expect(normalizarTelefone("+12345678")).toBe("+12345678");
    expect(normalizarTelefone("+123456789012345")).toBe("+123456789012345");
  });
});

describe("normalizarNome", () => {
  it("ajusta os espaços e exige duas palavras", () => {
    expect(normalizarNome("  Maria   Silva ")).toBe("Maria Silva");
    expect(normalizarNome("Maria")).toBeUndefined();
  });

  it("3 a 100 caracteres", () => {
    expect(normalizarNome("Al")).toBeUndefined();
    expect(normalizarNome("A B")).toBe("A B");
    expect(normalizarNome(`${"a".repeat(50)} ${"b".repeat(49)}`)).toHaveLength(100);
    expect(normalizarNome(`${"a".repeat(50)} ${"b".repeat(50)}`)).toBeUndefined();
  });

  it.each(["Compre em www.exemplo.com", "Veja https://x.com agora", "visite exemplo.com agora", "Ana loja.com.br"])(
    "recusa endereço da web: %s",
    (nome) => {
      expect(normalizarNome(nome)).toBeUndefined();
    },
  );

  it("aceita nomes com acento e hífen", () => {
    expect(normalizarNome("José da Conceição-Silva")).toBe("José da Conceição-Silva");
  });
});

describe("normalizarEmail", () => {
  it("minúsculas e sem espaços nas pontas", () => {
    expect(normalizarEmail("  Maria@Exemplo.COM ")).toBe("maria@exemplo.com");
  });
});

describe("formatarTelefoneBr", () => {
  it.each([
    ["", ""],
    ["1", "(1"],
    ["11", "(11"],
    ["119", "(11) 9"],
    ["1199999", "(11) 9999-9"],
    ["1133334444", "(11) 3333-4444"],
    ["11999999999", "(11) 99999-9999"],
    ["(11) 99999-9999", "(11) 99999-9999"],
    ["119999999999999", "(11) 99999-9999"], // passou do limite: corta
    ["5511999999999", "(11) 99999-9999"], // colado com o código do Brasil
    ["abc11x", "(11"],
  ])("%j vira %j", (entrada, esperado) => {
    expect(formatarTelefoneBr(entrada)).toBe(esperado);
  });

  it("número internacional (+) fica como foi digitado", () => {
    expect(formatarTelefoneBr("+1 415 555 0100")).toBe("+1 415 555 0100");
  });

  it("o resultado sempre é aceito pelo normalizarTelefone quando completo", () => {
    for (const completo of ["11999999999", "1133334444"]) {
      expect(normalizarTelefone(formatarTelefoneBr(completo))).toBe(`+55${completo}`);
    }
  });
});
