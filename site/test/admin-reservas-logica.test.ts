import { describe, expect, it } from "vitest";

import type { EntradaDaFilaDoAdmin, ReservaDoAdmin } from "../src/lib/admin/apiAdmin";
import {
  analisarDesconto,
  analisarMotivo,
  filaDaReserva,
  linkParaFalarComOHospede,
  linkParaFalarComQuemEspera,
  prazoRestante,
  reservaEstaNaAba,
  STATUS_DA_ABA,
} from "../src/lib/admin/reservasAdmin";

const reserva = (extra: Partial<ReservaDoAdmin> = {}): ReservaDoAdmin => ({
  reservaId: "01HQRESERVA00000000000ABCD",
  casaId: "C1",
  casaNome: "Casa do Lago",
  status: "SOLICITADA",
  origem: "WHATSAPP",
  checkin: "2026-11-20",
  checkout: "2026-11-23",
  hospedes: 7,
  hospede: { nome: "Maria Silva", email: "maria@exemplo.com", telefone: "+5511999999999" },
  valores: { totalCentavos: 220_000, descontoCentavos: 0 },
  criadoEm: "2026-10-01T12:00:00-03:00",
  ...extra,
});
const espera = (extra: Partial<EntradaDaFilaDoAdmin> = {}): EntradaDaFilaDoAdmin => ({
  esperaId: "E1", casaId: "C1", casaNome: "Casa do Lago", status: "AGUARDANDO", checkin: "2026-11-20", checkout: "2026-11-22", hospedes: 4,
  hospede: { nome: "João Souza", email: "j@x.com", telefone: "+5511988887777" }, expiraEm: "2026-11-20T02:00:00-03:00", criadoEm: "2026-10-01T13:00:00-03:00", precisaAvisar: false, ...extra,
});

describe("abas", () => {
  it("cada status cai em exatamente uma aba", () => {
    for (const status of ["SOLICITADA", "CONFIRMADA", "RECUSADA", "EXPIRADA", "CANCELADA", "CONCLUIDA"] as const) {
      const abas = (Object.keys(STATUS_DA_ABA) as (keyof typeof STATUS_DA_ABA)[]).filter((a) => reservaEstaNaAba(reserva({ status }), a));
      expect(abas, status).toHaveLength(1);
    }
  });
});

describe("filaDaReserva", () => {
  it("só quem aguarda, na mesma casa e com período que se cruza, por ordem de chegada", () => {
    const fila = [
      espera({ esperaId: "tarde", criadoEm: "2026-10-02T10:00:00-03:00" }),
      espera({ esperaId: "cedo", criadoEm: "2026-10-01T10:00:00-03:00" }),
      espera({ esperaId: "outraCasa", casaId: "C2" }),
      espera({ esperaId: "semCruzar", checkin: "2026-11-23", checkout: "2026-11-25" }),
      espera({ esperaId: "promovida", status: "PROMOVIDA" }),
    ];
    expect(filaDaReserva(reserva(), fila).map((e) => e.esperaId)).toEqual(["cedo", "tarde"]);
  });

  it("o dia do check-out de um é o check-in do outro: não se cruzam", () => {
    expect(filaDaReserva(reserva({ checkin: "2026-11-20", checkout: "2026-11-22" }), [espera({ checkin: "2026-11-22", checkout: "2026-11-24" })])).toEqual([]);
  });
});

describe("analisarDesconto", () => {
  it("vazio é zero; dinheiro vira centavos; lixo é recusado", () => {
    expect(analisarDesconto("")).toEqual({ ok: true, centavos: 0 });
    expect(analisarDesconto("  ")).toEqual({ ok: true, centavos: 0 });
    expect(analisarDesconto("200")).toEqual({ ok: true, centavos: 20_000 });
    expect(analisarDesconto("R$ 150,50")).toEqual({ ok: true, centavos: 15_050 });
    expect(analisarDesconto("abc").ok).toBe(false);
  });
});

describe("analisarMotivo", () => {
  it("3 a 500 caracteres, sem <, aparado", () => {
    expect(analisarMotivo("  Período comprometido ")).toEqual({ ok: true, motivo: "Período comprometido" });
    expect(analisarMotivo("ab").ok).toBe(false);
    expect(analisarMotivo("   ").ok).toBe(false);
    expect(analisarMotivo("a".repeat(500)).ok).toBe(true);
    expect(analisarMotivo("a".repeat(501)).ok).toBe(false);
    expect(analisarMotivo("<b>x</b>").ok).toBe(false);
  });
});

describe("prazoRestante", () => {
  const agora = new Date("2026-10-01T12:00:00-03:00");
  it("descreve o que falta", () => {
    expect(prazoRestante(undefined, agora)).toBeUndefined();
    expect(prazoRestante("2026-10-01T12:00:00-03:00", agora)).toBe("vencida");
    expect(prazoRestante("2026-10-01T11:00:00-03:00", agora)).toBe("vencida");
    expect(prazoRestante("2026-10-01T12:30:00-03:00", agora)).toBe("vence em menos de 1 h");
    expect(prazoRestante("2026-10-01T17:00:00-03:00", agora)).toBe("vence em 5 h");
    expect(prazoRestante("2026-10-03T11:00:00-03:00", agora)).toBe("vence em 47 h");
    expect(prazoRestante("2026-10-04T12:00:00-03:00", agora)).toBe("vence em 3 dias");
  });
});

describe("links de WhatsApp para o admin", () => {
  it("fala com o hóspede citando o código, nunca o e-mail", () => {
    const url = linkParaFalarComOHospede(reserva()) ?? "";
    expect(url.startsWith("https://wa.me/5511999999999?text=")).toBe(true);
    const mensagem = decodeURIComponent(url.split("text=")[1] ?? "");
    expect(mensagem).toContain("Maria");
    expect(mensagem).toContain("RESERVA00000000000ABCD".slice(-8).toUpperCase());
    expect(url).not.toContain("exemplo.com");
  });

  it("telefone inutilizável: sem link", () => {
    expect(linkParaFalarComOHospede(reserva({ hospede: { nome: "A B", email: "a@b.c", telefone: "123" } }))).toBeUndefined();
    expect(linkParaFalarComQuemEspera(espera())?.startsWith("https://wa.me/5511988887777")).toBe(true);
  });
});
