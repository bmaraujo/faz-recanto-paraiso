// @vitest-environment happy-dom
/** A tela do dashboard (UC-A18) contra uma API falsa. */
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";

import { esperar, guardarSessaoDeAdmin, json, simularRede } from "./apoio-admin";

const CASA = "01HQCASA000000000000000001";
const VAZIO = { porMes: [], maisPedidas: [] };
const PAINEL = {
  hoje: "2026-10-10",
  casas: [{ casaId: CASA, casaNome: "Casa do Lago" }],
  periodos: { dados: [{ nome: "Finados", inicio: "2026-10-31", fim: "2026-11-02", casas: [{ casaId: CASA, casaNome: "Casa do Lago", noitesLivres: 2 }] }] },
  pendencias: {
    dados: {
      pedidos: [{ reservaId: "R1", casaNome: "Casa do Lago", checkin: "2026-10-20", checkout: "2026-10-23", hospedeNome: "Maria Silva", telefone: "+5511999999999", totalCentavos: 175_000, expirada: false }],
      filaParaAvisar: [],
      casasIncompletas: [],
    },
  },
  casasHoje: { dados: [{ casaId: CASA, casaNome: "Casa do Lago", situacao: "ALUGADA", ate: "2026-10-13", pedidosAConfirmar: 1, naFila: 2 }] },
  proximas: { dados: [] },
  mesAtual: { dados: null, erro: "Não conseguimos carregar este bloco." },
  procura: {
    dados: {
      geral: { coletadaDesde: "2026-10-01", porMes: [{ mes: "2026-10", noites: 9 }, { mes: "2026-11", noites: 3 }], maisPedidas: [{ data: "2026-10-31", pedidos: 2 }] },
      porCasa: { [CASA]: VAZIO },
    },
  },
};

let raiz: HTMLElement;
const texto = () => raiz.textContent ?? "";

async function abrir(painel: unknown): Promise<void> {
  simularRede([(c) => (c.caminho === "/api/admin/painel" ? json(painel) : undefined)]);
  window.history.replaceState(null, "", "/admin");
  render(h(AppAdmin, {}), raiz);
  await esperar(() => raiz.querySelector(".painel-secao") !== null || texto().includes("primeira casa"), () => texto());
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  guardarSessaoDeAdmin();
  raiz = document.createElement("div");
  document.body.append(raiz);
  vi.spyOn(window.location, "assign").mockImplementation(vi.fn() as never);
});
afterEach(() => {
  render(null, raiz);
  raiz.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("dashboard", () => {
  it("é a tela de /admin, com aviso, pendências, situação e gráfico", async () => {
    await abrir(PAINEL);
    expect(window.location.pathname).toBe("/admin");
    for (const trecho of ["Finados está chegando", "Pedido a confirmar", "Alugada até", "2 pessoas na fila", "Dados coletados desde"]) {
      expect(texto()).toContain(trecho);
    }
    expect(raiz.querySelectorAll(".painel-grafico__barra")).toHaveLength(2);
    expect(raiz.querySelectorAll(".painel-tabela tbody tr")).toHaveLength(2);
  });

  it("um bloco com falha não derruba os outros", async () => {
    await abrir(PAINEL);
    expect(texto()).toContain("Não conseguimos carregar este bloco.");
    expect(texto()).toContain("Maria Silva");
  });

  it("sem casas, só convida a cadastrar", async () => {
    await abrir({ ...PAINEL, casas: [] });
    expect(texto()).toContain("Comece cadastrando a primeira casa");
    expect(texto()).not.toContain("Para resolver");
  });
});
