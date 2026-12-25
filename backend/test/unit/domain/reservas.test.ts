import { describe, expect, it } from "vitest";

import {
  ESTADOS_RESERVA,
  calcularExpiraEm,
  ehEstadoFinal,
  instanteDoCheckin,
  origensPermitidas,
  transicaoPermitida,
  ttlEmSegundos,
  vencida,
} from "../../../src/domain/reservas";

describe("máquina de estados da reserva", () => {
  it("SOLICITADA vai para todos os destinos, inclusive ela mesma (estender prazo)", () => {
    for (const para of ["SOLICITADA", "CONFIRMADA", "RECUSADA", "EXPIRADA", "CANCELADA"] as const) {
      expect(transicaoPermitida("SOLICITADA", para)).toBe(true);
    }
    expect(transicaoPermitida("SOLICITADA", "CONCLUIDA")).toBe(false);
  });

  it("CONFIRMADA só vai para CANCELADA ou CONCLUIDA", () => {
    const destinos = ESTADOS_RESERVA.filter((para) => transicaoPermitida("CONFIRMADA", para));
    expect(destinos).toEqual(["CANCELADA", "CONCLUIDA"]);
  });

  it.each(["RECUSADA", "EXPIRADA", "CANCELADA", "CONCLUIDA"] as const)("%s é final: não sai dela", (estado) => {
    expect(ehEstadoFinal(estado)).toBe(true);
    for (const para of ESTADOS_RESERVA) expect(transicaoPermitida(estado, para)).toBe(false);
  });

  it("SOLICITADA e CONFIRMADA não são finais", () => {
    expect(ehEstadoFinal("SOLICITADA")).toBe(false);
    expect(ehEstadoFinal("CONFIRMADA")).toBe(false);
  });

  it("origensPermitidas é o inverso das transições", () => {
    expect(origensPermitidas("CANCELADA")).toEqual(["SOLICITADA", "CONFIRMADA"]);
    expect(origensPermitidas("CONFIRMADA")).toEqual(["SOLICITADA"]);
    expect(origensPermitidas("CONCLUIDA")).toEqual(["CONFIRMADA"]);
    expect(origensPermitidas("EXPIRADA")).toEqual(["SOLICITADA"]);
  });
});

describe("calcularExpiraEm", () => {
  const agora = new Date("2026-10-01T12:00:00-03:00");

  it("agora + prazo, quando o check-in está longe", () => {
    const r = calcularExpiraEm({ agora, prazoHoras: 48, checkin: "2026-11-20", horarioCheckin: "14:00" });
    expect(r?.toISOString()).toBe(new Date("2026-10-03T12:00:00-03:00").toISOString());
  });

  it("nunca passa de 12 h antes do check-in", () => {
    const r = calcularExpiraEm({ agora, prazoHoras: 48, checkin: "2026-10-02", horarioCheckin: "14:00" });
    expect(r?.toISOString()).toBe(new Date("2026-10-02T02:00:00-03:00").toISOString());
  });

  it("empate entre o prazo e o teto escolhe qualquer um dos dois (mesmo instante)", () => {
    const r = calcularExpiraEm({ agora, prazoHoras: 14, checkin: "2026-10-02", horarioCheckin: "14:00" });
    expect(r?.toISOString()).toBe(new Date("2026-10-02T02:00:00-03:00").toISOString());
  });

  it("teto já vencido ou igual a agora: sem prazo possível", () => {
    expect(calcularExpiraEm({ agora, prazoHoras: 48, checkin: "2026-10-01", horarioCheckin: "14:00" })).toBeUndefined();
    expect(calcularExpiraEm({ agora: new Date("2026-10-02T02:00:00-03:00"), prazoHoras: 48, checkin: "2026-10-02", horarioCheckin: "14:00" })).toBeUndefined();
  });

  it("prazo zero não gera prazo", () => {
    expect(calcularExpiraEm({ agora, prazoHoras: 0, checkin: "2026-11-20", horarioCheckin: "14:00" })).toBeUndefined();
  });
});

describe("instanteDoCheckin", () => {
  it("usa o horário configurado no fuso de São Paulo", () => {
    expect(instanteDoCheckin("2026-11-20", "16:30").toISOString()).toBe("2026-11-20T19:30:00.000Z");
  });

  it("horário malformado cai no padrão de 14:00", () => {
    expect(instanteDoCheckin("2026-11-20", "tarde").toISOString()).toBe("2026-11-20T17:00:00.000Z");
  });
});

describe("ttlEmSegundos e vencida", () => {
  it("ttl em segundos inteiros", () => {
    expect(ttlEmSegundos(new Date("1970-01-01T00:00:00Z"), 1)).toBe(86_400);
    expect(ttlEmSegundos(new Date("1970-01-01T00:00:00.999Z"), 0)).toBe(0);
  });

  it("vencida compara o instante; sem prazo nunca vence", () => {
    const agora = new Date("2026-10-01T12:00:00-03:00");
    expect(vencida("2026-10-01T12:00:00-03:00", agora)).toBe(true);
    expect(vencida("2026-10-01T12:00:01-03:00", agora)).toBe(false);
    expect(vencida(undefined, agora)).toBe(false);
  });
});
