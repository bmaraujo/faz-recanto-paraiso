import { describe, expect, it } from "vitest";

import {
  MAX_NOITES_BLOQUEIO,
  calcularNoitesDoBloqueio,
  decidirBloqueio,
  ehBloqueioNoPassado,
  mensagemDeConflito,
  noitesProprias,
  type OcupacaoDetalhada,
} from "../../../src/domain/bloqueios";

const AGORA = new Date("2026-12-01T12:00:00-03:00");

function ocupacao(data: string, extras: Partial<OcupacaoDetalhada> = {}): OcupacaoDetalhada {
  return { data, tipo: "RESERVA", refId: "01HQRESERVA00000000000001", ...extras };
}

describe("calcularNoitesDoBloqueio (RN1, RN2, RN3)", () => {
  it("RN1: 10 a 15 são 6 noites, as duas pontas incluídas (caso 1)", () => {
    const resultado = calcularNoitesDoBloqueio("2026-12-10", "2026-12-15");

    expect(resultado).toEqual({
      ok: true,
      noites: ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"],
    });
  });

  it("A1/caso 2: inicio == fim é 1 noite", () => {
    expect(calcularNoitesDoBloqueio("2026-12-10", "2026-12-10")).toEqual({
      ok: true,
      noites: ["2026-12-10"],
    });
  });

  it("cruza a virada de mês e de ano", () => {
    const resultado = calcularNoitesDoBloqueio("2026-12-30", "2027-01-02");

    expect(resultado.ok && resultado.noites).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });

  it("RN2/E1/caso 3: fim antes de inicio → INTERVALO_INVALIDO", () => {
    const resultado = calcularNoitesDoBloqueio("2026-12-15", "2026-12-10");

    expect(resultado).toMatchObject({ ok: false, erro: { codigo: "INTERVALO_INVALIDO" } });
  });

  it("RN3: exatamente 60 noites passa; 61 não", () => {
    const sessenta = calcularNoitesDoBloqueio("2026-12-01", "2027-01-29");
    expect(sessenta.ok && sessenta.noites).toHaveLength(MAX_NOITES_BLOQUEIO);

    const sessentaEUma = calcularNoitesDoBloqueio("2026-12-01", "2027-01-30");
    expect(sessentaEUma).toMatchObject({ ok: false, erro: { codigo: "MAXIMO_NOITES" } });
  });

  it("E4/caso 4: 74 noites → MAXIMO_NOITES, com orientação e a contagem na mensagem", () => {
    const resultado = calcularNoitesDoBloqueio("2027-01-01", "2027-03-15");

    expect(resultado.ok).toBe(false);
    if (resultado.ok) return;
    expect(resultado.erro.codigo).toBe("MAXIMO_NOITES");
    expect(resultado.erro.mensagem).toContain("74");
    expect(resultado.erro.mensagem).toContain("divida");
  });

  it("um período de décadas responde MAXIMO_NOITES sem gerar as datas", () => {
    expect(calcularNoitesDoBloqueio("2026-01-01", "2099-12-31")).toMatchObject({
      ok: false,
      erro: { codigo: "MAXIMO_NOITES" },
    });
  });
});

describe("ehBloqueioNoPassado (A5)", () => {
  it("só é passado se começa antes de hoje", () => {
    expect(ehBloqueioNoPassado("2026-11-30", "2026-12-01")).toBe(true);
    expect(ehBloqueioNoPassado("2026-12-01", "2026-12-01")).toBe(false);
    expect(ehBloqueioNoPassado("2026-12-02", "2026-12-01")).toBe(false);
  });
});

describe("decidirBloqueio (RN4, RN5, A6)", () => {
  const NOITES = ["2026-12-10", "2026-12-11", "2026-12-12"];

  it("sem ocupação nenhuma, bloqueia todas as noites", () => {
    expect(decidirBloqueio(NOITES, [], AGORA, false)).toEqual({
      ok: true,
      noitesParaBloquear: NOITES,
      noitesIgnoradas: [],
    });
  });

  it("ocupação fora do período não interfere", () => {
    const resultado = decidirBloqueio(NOITES, [ocupacao("2026-12-20")], AGORA, false);

    expect(resultado.ok).toBe(true);
  });

  it("RN4/caso 5: reserva CONFIRMADA → conflito que nomeia a reserva", () => {
    const resultado = decidirBloqueio(
      NOITES,
      [ocupacao("2026-12-11", { refId: "01HQRESERVA00000000000042" })],
      AGORA,
      false,
    );

    expect(resultado).toEqual({
      ok: false,
      conflitos: [
        { data: "2026-12-11", tipo: "RESERVA", reservaId: "01HQRESERVA00000000000042", status: "CONFIRMADA" },
      ],
    });
  });

  it("caso 6: solicitação pendente ainda válida → conflito com status SOLICITADA", () => {
    const resultado = decidirBloqueio(
      NOITES,
      [ocupacao("2026-12-10", { pendente: true, expiraEm: "2026-12-02T12:00:00-03:00" })],
      AGORA,
      false,
    );

    expect(resultado).toMatchObject({ ok: false, conflitos: [{ tipo: "RESERVA", status: "SOLICITADA" }] });
  });

  it("RN5/caso 7: pendência VENCIDA não conta — a noite é bloqueável", () => {
    const resultado = decidirBloqueio(
      NOITES,
      [ocupacao("2026-12-10", { pendente: true, expiraEm: "2026-11-30T12:00:00-03:00" })],
      AGORA,
      false,
    );

    expect(resultado).toEqual({ ok: true, noitesParaBloquear: NOITES, noitesIgnoradas: [] });
  });

  it("pendência que vence exatamente agora também já não ocupa (não é `>`)", () => {
    const resultado = decidirBloqueio(
      NOITES,
      [ocupacao("2026-12-10", { pendente: true, expiraEm: "2026-12-01T12:00:00-03:00" })],
      AGORA,
      false,
    );

    expect(resultado.ok).toBe(true);
  });

  it("E3/caso 8: evento externo → conflito com o canal, sem expor o uid do VEVENT", () => {
    const resultado = decidirBloqueio(
      NOITES,
      [ocupacao("2026-12-12", { tipo: "EXTERNO", refId: "AIRBNB:uid-secreto-123@airbnb.com" })],
      AGORA,
      false,
    );

    expect(resultado).toEqual({
      ok: false,
      conflitos: [{ data: "2026-12-12", tipo: "EXTERNO", canal: "AIRBNB" }],
    });
    expect(JSON.stringify(resultado)).not.toContain("uid-secreto");
  });

  it("caso 9: sobre outro bloqueio sem a opção → conflito", () => {
    const resultado = decidirBloqueio(
      NOITES,
      [ocupacao("2026-12-11", { tipo: "BLOQUEIO", refId: "01HQBLOQUEIO0000000000001" })],
      AGORA,
      false,
    );

    expect(resultado).toEqual({
      ok: false,
      conflitos: [{ data: "2026-12-11", tipo: "BLOQUEIO", bloqueioId: "01HQBLOQUEIO0000000000001" }],
    });
  });

  it("A6/caso 9: sobre outro bloqueio COM a opção → cria só as livres e informa as ignoradas", () => {
    const resultado = decidirBloqueio(
      NOITES,
      [ocupacao("2026-12-11", { tipo: "BLOQUEIO", refId: "01HQBLOQUEIO0000000000001" })],
      AGORA,
      true,
    );

    expect(resultado).toEqual({
      ok: true,
      noitesParaBloquear: ["2026-12-10", "2026-12-12"],
      noitesIgnoradas: ["2026-12-11"],
    });
  });

  it("a opção de ignorar NUNCA passa por cima de reserva, mesmo junto de um bloqueio", () => {
    const resultado = decidirBloqueio(
      NOITES,
      [
        ocupacao("2026-12-10", { tipo: "BLOQUEIO", refId: "01HQBLOQUEIO0000000000001" }),
        ocupacao("2026-12-12"),
      ],
      AGORA,
      true,
    );

    expect(resultado.ok).toBe(false);
    expect(!resultado.ok && resultado.conflitos.map((c) => c.tipo)).toEqual(["BLOQUEIO", "RESERVA"]);
  });

  it("a opção de ignorar não vale para evento externo", () => {
    const resultado = decidirBloqueio(NOITES, [ocupacao("2026-12-10", { tipo: "EXTERNO", refId: "BOOKING:x" })], AGORA, true);

    expect(resultado.ok).toBe(false);
  });

  it("ignorar com TODAS as noites já bloqueadas é conflito, não um bloqueio vazio", () => {
    const todas = NOITES.map((data) => ocupacao(data, { tipo: "BLOQUEIO", refId: "01HQBLOQUEIO0000000000001" }));

    const resultado = decidirBloqueio(NOITES, todas, AGORA, true);

    expect(resultado.ok).toBe(false);
  });

  it("lista todos os conflitos, na ordem das noites", () => {
    const resultado = decidirBloqueio(NOITES, [ocupacao("2026-12-12"), ocupacao("2026-12-10")], AGORA, false);

    expect(!resultado.ok && resultado.conflitos.map((c) => c.data)).toEqual(["2026-12-10", "2026-12-12"]);
  });
});

describe("mensagemDeConflito", () => {
  it("reserva tem prioridade e pede o cancelamento antes de bloquear (E2)", () => {
    const mensagem = mensagemDeConflito([
      { data: "2026-12-10", tipo: "BLOQUEIO", bloqueioId: "x" },
      { data: "2026-12-11", tipo: "RESERVA", reservaId: "y", status: "CONFIRMADA" },
    ]);

    expect(mensagem).toContain("reservas");
    expect(mensagem).toContain("Cancele");
  });

  it("evento externo e bloqueio têm mensagens próprias", () => {
    expect(mensagemDeConflito([{ data: "2026-12-10", tipo: "EXTERNO", canal: "AIRBNB" }])).toContain("outra plataforma");
    expect(mensagemDeConflito([{ data: "2026-12-10", tipo: "BLOQUEIO", bloqueioId: "x" }])).toContain("bloqueadas");
  });

  it("sem conflitos (corrida esgotada) a mensagem pede para tentar de novo", () => {
    expect(mensagemDeConflito([])).toContain("Tente novamente");
  });
});

describe("noitesProprias (RN8, E9)", () => {
  const ID = "01HQBLOQUEIO0000000000001";

  it("devolve só as noites deste bloqueio, ordenadas", () => {
    const resultado = noitesProprias(
      [
        ocupacao("2026-12-12", { tipo: "BLOQUEIO", refId: ID }),
        ocupacao("2026-12-10", { tipo: "BLOQUEIO", refId: ID }),
      ],
      ID,
    );

    expect(resultado).toEqual(["2026-12-10", "2026-12-12"]);
  });

  it("E9/caso 16: noite que virou de outra reserva ou de outro bloqueio fica de fora", () => {
    const resultado = noitesProprias(
      [
        ocupacao("2026-12-10", { tipo: "BLOQUEIO", refId: ID }),
        ocupacao("2026-12-11"), // virou reserva
        ocupacao("2026-12-12", { tipo: "BLOQUEIO", refId: "01HQOUTROBLOQUEIO00000001" }),
      ],
      ID,
    );

    expect(resultado).toEqual(["2026-12-10"]);
  });

  it("uma RESERVA com o mesmo refId de um bloqueio não é apagada (confere o tipo também)", () => {
    expect(noitesProprias([ocupacao("2026-12-10", { tipo: "RESERVA", refId: ID })], ID)).toEqual([]);
  });
});
