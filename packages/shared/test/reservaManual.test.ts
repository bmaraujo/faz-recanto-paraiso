import { describe, expect, it } from "vitest";

import { ehErroCotacao, type ConfigPrecos, type Cotacao } from "../src/dominio/precos";
import { comValorCombinado, cotacaoDeTabela, statusDaReservaManual } from "../src/dominio/reservaManual";
import { reservaManualSchema } from "../src/schemas/reservaManual";

const PRECOS: ConfigPrecos = {
  diariaBaseCentavos: 50_000, diariaFimDeSemanaCentavos: 50_000, diasFimDeSemana: [],
  temporadas: [], feriados: [{ id: "r", nome: "Réveillon", inicio: "2026-12-29", fim: "2027-01-02", diariaCentavos: 90_000, minNoites: 4 }],
  minNoitesPadrao: 2, maxNoites: 5, taxaLimpezaCentavos: 20_000, hospedesInclusos: 6, capacidadeMaxima: 8, valorHospedeExtraPorNoiteCentavos: 0,
};
const cotar = (checkin: string, checkout: string, hospedes = 4) => cotacaoDeTabela(PRECOS, { checkin, checkout, hospedes });

describe("cotacaoDeTabela", () => {
  it.each([
    ["data passada", "2020-05-10", "2020-05-12", 2],
    ["uma noite só, abaixo do mínimo da casa e do feriado", "2026-12-30", "2026-12-31", 1],
    ["mais noites que o máximo da casa", "2027-03-01", "2027-03-11", 10],
  ])("aceita %s", (_caso, checkin, checkout, noites) => {
    const cotacao = cotar(checkin, checkout);
    expect(ehErroCotacao(cotacao)).toBe(false);
    expect((cotacao as Cotacao).noites).toBe(noites);
  });

  it.each([
    ["capacidade", cotar("2027-03-01", "2027-03-03", 9), "CAPACIDADE_EXCEDIDA"],
    ["mais de 60 noites", cotar("2027-03-01", "2027-05-02"), "MAXIMO_NOITES"],
    ["check-out igual ao check-in", cotar("2027-03-01", "2027-03-01"), "INTERVALO_INVALIDO"],
  ])("mantém a regra de %s", (_caso, cotacao, erro) => {
    expect(cotacao).toMatchObject({ erro });
  });
});

describe("comValorCombinado", () => {
  it("vira uma linha só, e a soma do detalhamento é o total", () => {
    const resultado = comValorCombinado(cotar("2027-03-01", "2027-03-03") as Cotacao, 80_000);
    expect(resultado.totalCentavos).toBe(80_000);
    expect(resultado.detalhamento.reduce((soma, linha) => soma + linha.valorCentavos, 0)).toBe(80_000);
    expect(resultado.subtotalDiariasCentavos - resultado.descontoCentavos + resultado.taxaLimpezaCentavos).toBe(80_000);
    expect(resultado.noites).toBe(2);
  });
});

describe("statusDaReservaManual", () => {
  it.each([
    ["2026-10-01", "CONFIRMADA"],
    ["2026-09-30", "CONCLUIDA"],
  ])("check-out %s, hoje 2026-10-01: %s", (checkout, status) => {
    expect(statusDaReservaManual(checkout, "2026-10-01")).toBe(status);
  });
});

describe("reservaManualSchema", () => {
  const base = { casaId: "01HQCASA000000000000000001", checkin: "2027-03-01", checkout: "2027-03-03", hospedes: 4, canal: "WHATSAPP" };

  it("aceita um nome só e um contato só, normalizando o telefone", () => {
    const r = reservaManualSchema.parse({ ...base, hospede: { nome: "  João ", telefone: "(11) 98888-7777" } });
    expect(r.hospede).toEqual({ nome: "João", telefone: "+5511988887777", email: "" });
  });

  it.each([
    ["nome vazio", { nome: " " }],
    ["telefone incompleto", { nome: "João", telefone: "123" }],
    ["e-mail torto", { nome: "João", email: "joao@" }],
  ])("recusa %s", (_caso, hospede) => {
    expect(reservaManualSchema.safeParse({ ...base, hospede }).success).toBe(false);
  });
});
