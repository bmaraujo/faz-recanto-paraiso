import { describe, expect, it } from "vitest";

import { noitesDe } from "@recanto/shared";

import {
  mesesMovimentados,
  noitesLivresNoPeriodo,
  noitesOcupadasNoMes,
  periodosProximos,
  proximasLocacoes,
  resumirProcura,
  situacaoDaCasa,
  type PedidoDeProcura,
} from "../../../src/domain/painel";

const HOJE = "2026-10-10";
const AGORA = new Date("2026-10-10T12:00:00-03:00");
const reserva = (checkin: string, checkout: string, status = "CONFIRMADA", extra = {}) => ({
  casaId: "A", status, checkin, checkout, noites: noitesDe(checkin, checkout), ...extra,
});
const pedido = (checkin: string, checkout: string, criadoEm = "2025-01-10T10:00:00-03:00"): PedidoDeProcura => ({ casaId: "A", checkin, checkout, criadoEm });

describe("situação da casa hoje", () => {
  it("check-in hoje: alugada", () => {
    expect(situacaoDaCasa([reserva(HOJE, "2026-10-12")], [], HOJE, AGORA)).toEqual({ situacao: "ALUGADA", ate: "2026-10-12" });
  });
  it("check-out hoje: livre", () => {
    expect(situacaoDaCasa([reserva("2026-10-08", HOJE)], [], HOJE, AGORA).situacao).toBe("LIVRE");
  });
  it("pedido pendente para hoje não é alugada", () => {
    expect(situacaoDaCasa([reserva(HOJE, "2026-10-12", "SOLICITADA")], [], HOJE, AGORA).situacao).toBe("AGUARDANDO");
  });
  it("pedido com prazo vencido não segura a casa", () => {
    const vencido = reserva(HOJE, "2026-10-12", "SOLICITADA", { expiraEm: "2026-10-09T10:00:00-03:00" });
    expect(situacaoDaCasa([vencido], [], HOJE, AGORA).situacao).toBe("LIVRE");
  });
  it("bloqueio mostra o motivo", () => {
    const r = situacaoDaCasa([], [{ inicio: "2026-10-09", fim: HOJE, motivo: "Pintura" }], HOJE, AGORA);
    expect(r).toEqual({ situacao: "BLOQUEADA", ate: HOJE, motivo: "Pintura" });
  });
});

describe("locações e mês", () => {
  it("só confirmadas, dos próximos 90 dias, por data", () => {
    const lista = proximasLocacoes(
      [reserva("2026-12-01", "2026-12-03"), reserva("2027-03-01", "2027-03-03"), reserva("2026-10-20", "2026-10-22"), reserva("2026-10-15", "2026-10-16", "SOLICITADA")],
      HOJE,
    );
    expect(lista.map((r) => r.checkin)).toEqual(["2026-10-20", "2026-12-01"]);
  });
  it("conta só as noites dentro do mês", () => {
    expect(noitesOcupadasNoMes([reserva("2026-09-29", "2026-10-03"), reserva("2026-10-10", "2026-10-12", "CANCELADA")], "2026-10")).toBe(2);
  });
});

describe("procura", () => {
  it("soma noites por mês, sem buracos, e ordena as datas mais pedidas", () => {
    const r = resumirProcura([pedido("2026-10-30", "2026-11-02"), pedido("2027-01-10", "2027-01-11"), pedido("2026-10-31", "2026-11-01")], HOJE);
    expect(r.porMes).toEqual([{ mes: "2026-10", noites: 3 }, { mes: "2026-11", noites: 1 }, { mes: "2026-12", noites: 0 }, { mes: "2027-01", noites: 1 }]);
    expect(r.maisPedidas[0]).toEqual({ data: "2026-10-31", pedidos: 2 });
    expect(r.coletadaDesde).toBe("2025-01-10");
  });
  it("sem 12 meses de coleta não há mês movimentado", () => {
    expect(mesesMovimentados([pedido("2026-01-01", "2026-01-20", "2025-11-10T10:00:00-03:00")], HOJE)).toEqual([]);
  });
  it("com 12 meses, o mês muito acima da média aparece", () => {
    expect(mesesMovimentados([pedido("2026-01-01", "2026-01-20"), pedido("2026-05-01", "2026-05-02")], HOJE)).toEqual([1]);
  });
});

describe("períodos movimentados", () => {
  const feriado = (inicio: string) => ({ nome: "Feriado", inicio, fim: inicio });
  it("avisa a 59 e a 60 dias, não a 61", () => {
    expect(periodosProximos([feriado("2026-12-08")], [], HOJE)).toHaveLength(1);
    expect(periodosProximos([feriado("2026-12-09")], [], HOJE)).toHaveLength(1);
    expect(periodosProximos([feriado("2026-12-10")], [], HOJE)).toHaveLength(0);
  });
  it("some depois que termina e não repete o mesmo feriado de duas casas", () => {
    expect(periodosProximos([feriado("2026-10-09")], [], HOJE)).toEqual([]);
    expect(periodosProximos([feriado("2026-11-02"), feriado("2026-11-02")], [], HOJE)).toHaveLength(1);
  });
  it("mês do histórico usa a próxima ocorrência", () => {
    expect(periodosProximos([], [11, 3], HOJE)).toEqual([{ nome: "Novembro (muita procura)", inicio: "2026-11-01", fim: "2026-11-30" }]);
  });
  it("conta as noites livres a partir de hoje", () => {
    const periodo = { nome: "x", inicio: "2026-10-08", fim: "2026-10-12" };
    expect(noitesLivresNoPeriodo(periodo, new Set(["2026-10-11"]), HOJE)).toBe(2);
  });
});
