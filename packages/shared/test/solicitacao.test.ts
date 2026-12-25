import { describe, expect, it } from "vitest";

import {
  OBSERVACAO_TAMANHO_MAXIMO,
  filaEntradaSchema,
  solicitacaoEntradaSchema,
  tokenDeAcessoSchema,
} from "../src/schemas/solicitacao";

const BASE = {
  casaId: "01HQAAAAAAAAAAAAAAAAAAAAAA",
  checkin: "2026-11-20",
  checkout: "2026-11-23",
  hospedes: 7,
  nome: "  Maria   Silva ",
  email: " Maria@Exemplo.com ",
  telefone: "(11) 99999-9999",
  aceiteTermos: true as const,
};

const camposComErro = (resultado: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  resultado.error?.issues.map((i) => i.path.join(".")) ?? [];

describe("solicitacaoEntradaSchema", () => {
  it("normaliza nome, e-mail e telefone; o canal padrão é o site", () => {
    const resultado = solicitacaoEntradaSchema.parse(BASE);
    expect(resultado).toMatchObject({
      nome: "Maria Silva",
      email: "maria@exemplo.com",
      telefone: "+5511999999999",
      canal: "SITE",
    });
  });

  it("aceita o canal WHATSAPP e recusa outros", () => {
    expect(solicitacaoEntradaSchema.parse({ ...BASE, canal: "WHATSAPP" }).canal).toBe("WHATSAPP");
    expect(solicitacaoEntradaSchema.safeParse({ ...BASE, canal: "FACEBOOK" }).success).toBe(false);
  });

  it("o aceite precisa ser exatamente true", () => {
    for (const aceiteTermos of [false, "true", 1, undefined]) {
      const resultado = solicitacaoEntradaSchema.safeParse({ ...BASE, aceiteTermos });
      expect(resultado.success).toBe(false);
      expect(camposComErro(resultado)).toContain("aceiteTermos");
    }
  });

  it.each([
    ["nome", { nome: "Maria" }],
    ["email", { email: "sem-arroba" }],
    ["telefone", { telefone: "123" }],
    ["checkin", { checkin: "2026-02-30" }],
    ["hospedes", { hospedes: 0 }],
    ["casaId", { casaId: "abc" }],
    ["observacao", { observacao: "<b>oi</b>" }],
  ])("recusa %s inválido e aponta o campo", (campo, troca) => {
    const resultado = solicitacaoEntradaSchema.safeParse({ ...BASE, ...troca });
    expect(resultado.success).toBe(false);
    expect(camposComErro(resultado)).toContain(campo);
  });

  it("observação: aparada, e até 1.000 caracteres", () => {
    expect(solicitacaoEntradaSchema.parse({ ...BASE, observacao: "  chegamos às 18h " }).observacao).toBe("chegamos às 18h");
    expect(solicitacaoEntradaSchema.safeParse({ ...BASE, observacao: "a".repeat(OBSERVACAO_TAMANHO_MAXIMO) }).success).toBe(true);
    expect(solicitacaoEntradaSchema.safeParse({ ...BASE, observacao: "a".repeat(OBSERVACAO_TAMANHO_MAXIMO + 1) }).success).toBe(false);
  });

  it("e-mail acima de 150 caracteres é recusado", () => {
    const longo = `${"a".repeat(144)}@ex.com`; // 151 caracteres
    expect(solicitacaoEntradaSchema.safeParse({ ...BASE, email: longo }).success).toBe(false);
  });

  it("deixa passar os campos antirrobô para o handler decidir", () => {
    const resultado = solicitacaoEntradaSchema.parse({ ...BASE, _hp: "robo", _t: 10 });
    expect(resultado._hp).toBe("robo");
    expect(resultado._t).toBe(10);
  });
});

describe("filaEntradaSchema", () => {
  const FILA = { ...BASE, aceiteAviso: true as const, aceitePrivacidade: true as const };
  const { aceiteTermos: _naoUsado, ...semTermos } = FILA;

  it("exige o aviso e a privacidade", () => {
    expect(filaEntradaSchema.safeParse(semTermos).success).toBe(true);
    expect(camposComErro(filaEntradaSchema.safeParse({ ...semTermos, aceiteAviso: false }))).toContain("aceiteAviso");
    expect(camposComErro(filaEntradaSchema.safeParse({ ...semTermos, aceitePrivacidade: false }))).toContain("aceitePrivacidade");
  });

  it("normaliza os contatos como a solicitação", () => {
    expect(filaEntradaSchema.parse(semTermos)).toMatchObject({ email: "maria@exemplo.com", telefone: "+5511999999999" });
  });
});

describe("tokenDeAcessoSchema", () => {
  it("32 bytes em base64url são 43 caracteres", () => {
    expect(tokenDeAcessoSchema.safeParse("a".repeat(43)).success).toBe(true);
    expect(tokenDeAcessoSchema.safeParse("a-_".padEnd(43, "Z")).success).toBe(true);
    expect(tokenDeAcessoSchema.safeParse("a".repeat(42)).success).toBe(false);
    expect(tokenDeAcessoSchema.safeParse("a".repeat(44)).success).toBe(false);
    expect(tokenDeAcessoSchema.safeParse(`${"a".repeat(42)}=`).success).toBe(false);
  });
});
