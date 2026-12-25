import { describe, expect, it } from "vitest";

import { ErroApi } from "../src/lib/api";
import {
  analisarPedido,
  caminhoDaFila,
  caminhoDaReserva,
  formatarPrazo,
  lerIdentificacaoDaUrl,
  rumoDoErro,
} from "../src/lib/pedido";

const VALIDO = { nome: "  Maria   Silva ", email: " Maria@Exemplo.com ", telefone: "(11) 99999-9999", aceite: true };

describe("analisarPedido", () => {
  it("normaliza nome, e-mail e telefone", () => {
    expect(analisarPedido(VALIDO)).toEqual({
      ok: true,
      contato: { nome: "Maria Silva", email: "maria@exemplo.com", telefone: "+5511999999999" },
    });
  });

  it("aponta cada campo inválido de uma vez, com a mensagem da tela", () => {
    const r = analisarPedido({ nome: "Maria", email: "maria", telefone: "123", aceite: false });
    expect(r).toEqual({
      ok: false,
      erros: {
        nome: "Informe seu nome e sobrenome.",
        email: "Informe um e-mail válido.",
        telefone: "Informe o telefone com DDD, por exemplo (11) 99999-9999.",
        aceite: "É preciso aceitar para continuar.",
      },
    });
  });

  it.each([
    ["nome", { nome: "Maria" }],
    ["email", { email: "sem-arroba" }],
    ["email", { email: "a@b" }],
    ["email", { email: `${"a".repeat(145)}@b.com` }],
    ["telefone", { telefone: "99999-9999" }],
    ["aceite", { aceite: false }],
  ] as const)("só o campo %s falha", (campo, troca) => {
    const r = analisarPedido({ ...VALIDO, ...troca });
    expect(r.ok).toBe(false);
    expect(Object.keys(r.ok ? {} : r.erros)).toEqual([campo]);
  });
});

describe("rumoDoErro", () => {
  const regra = (erro: string, mensagem: string, detalhes: Record<string, unknown> = {}) =>
    new ErroApi("REGRA", 409, { erro, mensagem, detalhes });

  it("datas tomadas: atualiza o calendário e diz se cabe a fila", () => {
    expect(rumoDoErro(regra("DATAS_INDISPONIVEIS", "Tomadas.", { podeEntrarNaFila: true }))).toEqual({
      tipo: "DATAS_TOMADAS", podeEntrarNaFila: true, mensagem: "Tomadas.",
    });
    expect(rumoDoErro(regra("DATAS_INDISPONIVEIS", "Tomadas.", { podeEntrarNaFila: false }))).toMatchObject({ podeEntrarNaFila: false });
    expect(rumoDoErro(regra("DATAS_INDISPONIVEIS", "Tomadas."))).toMatchObject({ podeEntrarNaFila: false });
  });

  it("outro erro de regra mostra a mensagem do servidor", () => {
    expect(rumoDoErro(regra("LIMITE_DE_SOLICITACOES", "Pedidos demais."))).toEqual({ tipo: "MENSAGEM", mensagem: "Pedidos demais." });
  });

  it("rede, timeout, 500 e erro desconhecido viram a mensagem genérica, sem texto técnico", () => {
    for (const erro of [new ErroApi("REDE"), new ErroApi("TIMEOUT"), new ErroApi("SERVIDOR", 500), new Error("boom"), "x"]) {
      const r = rumoDoErro(erro);
      expect(r.tipo).toBe("INDISPONIVEL");
      expect(r.mensagem).not.toMatch(/boom|500|REDE/);
    }
  });

  it("erro de regra sem corpo também é tratado como indisponível", () => {
    expect(rumoDoErro(new ErroApi("REGRA", 422)).tipo).toBe("INDISPONIVEL");
  });
});

describe("formatarPrazo e caminhos", () => {
  it("formata o prazo no horário que o servidor mandou, sem converter fuso", () => {
    expect(formatarPrazo("2026-10-03T12:00:00-03:00")).toBe("03/10 às 12h00");
    expect(formatarPrazo("2026-12-31T23:59:00-03:00")).toBe("31/12 às 23h59");
  });

  it("monta e lê os links de acompanhamento (ida e volta)", () => {
    const reserva = caminhoDaReserva("01HQ", "ab-_c");
    expect(reserva).toBe("/reserva/?id=01HQ&t=ab-_c");
    expect(lerIdentificacaoDaUrl(reserva.slice(reserva.indexOf("?")))).toEqual({ id: "01HQ", token: "ab-_c" });
    expect(caminhoDaFila("E1", "tok")).toBe("/fila/?id=E1&t=tok");
  });

  it("identificação incompleta ou vazia não vale", () => {
    for (const consulta of ["", "?id=1", "?t=1", "?id=&t=1", "?id=1&t="]) expect(lerIdentificacaoDaUrl(consulta)).toBeUndefined();
  });
});
