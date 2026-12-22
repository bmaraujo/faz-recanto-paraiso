import { describe, expect, it } from "vitest";

import { montarMensagem, montarUrlWhatsApp, TAMANHO_MAXIMO_MENSAGEM } from "../src/lib/whatsapp";

describe("WhatsApp (UC-P07)", () => {
  it("usa só dígitos do número E.164 e codifica a mensagem", () => {
    const url = montarUrlWhatsApp("+55 (35) 99999-9999", "Olá & tudo?");
    expect(url).toBe("https://wa.me/5535999999999?text=Ol%C3%A1%20%26%20tudo%3F");
  });

  it.each([undefined, "", "abc", "123", "1".repeat(16)])("sem número usável (%s) não há link", (numero) => {
    expect(montarUrlWhatsApp(numero, "oi")).toBeUndefined();
  });

  it("a mensagem da casa cita o nome da casa", () => {
    expect(montarMensagem({ tipo: "casa", nomeDaCasa: "Casa do Lago" })).toContain("Casa do Lago");
  });

  it("corta mensagem longa antes do encode (E3)", () => {
    const mensagem = montarMensagem({ tipo: "casa", nomeDaCasa: "x".repeat(2000) });
    expect(mensagem).toHaveLength(TAMANHO_MAXIMO_MENSAGEM);
  });
});
