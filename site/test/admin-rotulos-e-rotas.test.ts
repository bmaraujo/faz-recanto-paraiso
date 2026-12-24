import { describe, expect, it } from "vitest";

import { formatarAtualizacao, pendenciasDaCasa, rotuloDoStatus } from "../src/lib/admin/rotulos";
import { resolverRotaDoAdmin } from "../src/lib/admin/rotaDoAdmin";

describe("resolverRotaDoAdmin", () => {
  it.each([
    ["/admin", "inicio"],
    ["/admin/", "inicio"],
    ["/admin/casas", "casas"],
    ["/admin/casas/", "casas"],
    ["/admin/callback", "callback"],
  ] as const)("%s → %s", (caminho, nome) => {
    expect(resolverRotaDoAdmin(caminho)).toEqual({ nome });
  });

  it.each(["/admin/nao-existe", "/admin/casas/abc/fotos/x/y", "/outro", "/admin/callback/extra"])(
    "%s é desconhecida (a tela explica, não quebra)",
    (caminho) => {
      expect(resolverRotaDoAdmin(caminho)).toEqual({ nome: "desconhecida" });
    },
  );
});

describe("rotuloDoStatus", () => {
  it("traduz os três estados", () => {
    expect(rotuloDoStatus("RASCUNHO")).toBe("Rascunho");
    expect(rotuloDoStatus("ATIVA")).toBe("Ativa");
    expect(rotuloDoStatus("INATIVA")).toBe("Inativa");
  });
});

describe("pendenciasDaCasa (o que falta para ativar, RN7)", () => {
  const base = { status: "RASCUNHO", completa: false, temPrecos: true, totalFotos: 3 } as const;

  it("casa completa não tem pendência", () => {
    expect(pendenciasDaCasa({ ...base, completa: true })).toEqual([]);
  });

  it("aponta fotos e preços que faltam", () => {
    expect(pendenciasDaCasa({ ...base, totalFotos: 0, temPrecos: false })).toEqual(["Sem fotos", "Sem preços válidos"]);
  });

  it("incompleta mesmo com fotos e preços: falta texto", () => {
    expect(pendenciasDaCasa(base)).toEqual(["Falta o resumo ou a descrição"]);
  });

  it("casa já ativa não mostra pendência (não há o que ativar)", () => {
    expect(pendenciasDaCasa({ ...base, status: "ATIVA", totalFotos: 0 })).toEqual([]);
  });
});

describe("formatarAtualizacao", () => {
  it("mostra no fuso de São Paulo, em português", () => {
    expect(formatarAtualizacao("2026-10-11T18:04:00-03:00")).toBe("11/10/2026 às 18:04");
    // Mesmo instante em UTC: continua mostrando o horário de São Paulo.
    expect(formatarAtualizacao("2026-10-11T21:04:00Z")).toBe("11/10/2026 às 18:04");
  });

  it("data inválida não quebra a lista", () => {
    expect(formatarAtualizacao("não é data")).toBe("—");
  });
});
