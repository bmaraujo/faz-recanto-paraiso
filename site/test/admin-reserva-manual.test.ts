// @vitest-environment happy-dom
/** A tela de reserva manual (UC-A11) contra uma API falsa, e as regras do formulário. */
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";
import { analisarReserva, formularioDeReservaVazio, valorDeTabela } from "../src/lib/admin/formularioReserva";
import { resolverRotaDoAdmin } from "../src/lib/admin/rotaDoAdmin";

import { assentar, botao, erroDeApi, esperar, guardarSessaoDeAdmin, json, simularRede, type Rota } from "./apoio-admin";

const CASA = "01HQCASA000000000000000001";
const PRECOS = {
  diariaBaseCentavos: 50_000, diariaFimDeSemanaCentavos: 50_000, diasFimDeSemana: [], temporadas: [], feriados: [],
  minNoitesPadrao: 2, maxNoites: 30, taxaLimpezaCentavos: 25_000, hospedesInclusos: 6, capacidadeMaxima: 10, valorHospedeExtraPorNoiteCentavos: 0,
};
const PREENCHIDO = { ...formularioDeReservaVazio(CASA), checkin: "2099-11-20", checkout: "2099-11-23", hospedes: "4", nome: "João", telefone: "11988887777" };

describe("formulário da reserva manual", () => {
  it("monta a entrada com o valor combinado em centavos", () => {
    const r = analisarReserva({ ...PREENCHIDO, valorDiferente: true, valorCombinado: "1.850,50" });
    expect(r).toMatchObject({ ok: true, entrada: { totalCentavosCombinado: 185_050, hospedes: 4 } });
  });

  it.each([
    ["sem contato", { telefone: "" }, "telefone"],
    ["saída antes da entrada", { checkout: "2099-11-19" }, "checkout"],
    ["sem hóspedes", { hospedes: "" }, "hospedes"],
    ["valor que não é dinheiro", { valorDiferente: true, valorCombinado: "muito" }, "valorCombinado"],
  ])("aponta o campo: %s", (_caso, parcial, campo) => {
    const r = analisarReserva({ ...PREENCHIDO, ...parcial });
    expect(r.ok ? [] : Object.keys(r.erros)).toContain(campo);
  });

  it("mostra o preço de tabela do que está preenchido", () => {
    expect(valorDeTabela(PREENCHIDO, PRECOS)).toEqual({ totalCentavos: 175_000, noites: 3 });
    expect(valorDeTabela({ ...PREENCHIDO, hospedes: "11" }, PRECOS)).toHaveProperty("aviso");
    expect(valorDeTabela({ ...PREENCHIDO, checkin: "" }, PRECOS)).toBeUndefined();
  });

  it("reconhece as rotas de nova reserva e de edição", () => {
    expect(resolverRotaDoAdmin("/admin/reservas/nova")).toEqual({ nome: "reserva-nova" });
    expect(resolverRotaDoAdmin(`/admin/reservas/${CASA}`)).toEqual({ nome: "reserva", reservaId: CASA });
    expect(resolverRotaDoAdmin("/admin/reservas/xyz")).toEqual({ nome: "desconhecida" });
  });
});

let raiz: HTMLElement;
const texto = () => raiz.textContent ?? "";

const base: Rota = (c) => {
  if (c.metodo === "GET" && c.caminho === "/api/admin/casas") return json({ casas: [{ casaId: CASA, nome: "Casa do Lago" }] });
  if (c.metodo === "GET" && c.caminho.endsWith("/precos")) return json({ ...PRECOS, versao: 1, valido: true, avisos: [] });
  return undefined;
};

function digitar(campo: string, valor: string): void {
  const input = raiz.querySelector<HTMLInputElement>(`#campo-reserva-${campo}`);
  if (input === null) throw new Error(`Não há campo ${campo}. Texto: ${texto()}`);
  input.value = valor;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function abrirEPreencher(): Promise<void> {
  window.history.replaceState(null, "", "/admin/reservas/nova");
  render(h(AppAdmin, {}), raiz);
  await esperar(() => raiz.querySelector("#campo-reserva-checkin") !== null, () => texto());
  digitar("checkin", "2099-11-20");
  digitar("checkout", "2099-11-23");
  digitar("hospedes", "4");
  digitar("nome", "João Souza");
  digitar("telefone", "11988887777");
  await assentar();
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

describe("tela de nova reserva", () => {
  it("mostra o valor de tabela, cria e avisa que não há e-mail", async () => {
    const chamadas = simularRede([
      base,
      (c) => (c.metodo === "POST" && c.caminho === "/api/admin/reservas" ? json({ reserva: {}, filaParaAvisar: 0 }, 201) : undefined),
    ]);
    await abrirEPreencher();
    await esperar(() => texto().includes("Pela tabela"), () => texto());
    botao(raiz, "Criar reserva confirmada").click();
    await esperar(() => texto().includes("Reserva criada."), () => texto());

    const post = chamadas.find((c) => c.metodo === "POST");
    expect(post?.corpo).toMatchObject({ casaId: CASA, hospedes: 4, canal: "WHATSAPP", hospede: { nome: "João Souza" } });
    expect(texto()).toContain("Nenhum e-mail é enviado");
  });

  it("datas ocupadas: mostra o conflito e não perde o que foi digitado", async () => {
    simularRede([
      base,
      (c) =>
        c.metodo === "POST"
          ? erroDeApi(409, "DATAS_INDISPONIVEIS", "Parte destas datas já está ocupada.", { conflitos: [{ data: "2099-11-21", tipo: "BLOQUEIO", bloqueioId: "B1" }] })
          : undefined,
    ]);
    await abrirEPreencher();
    botao(raiz, "Criar reserva confirmada").click();
    await esperar(() => texto().includes("Parte destas datas já está ocupada."), () => texto());

    expect(raiz.querySelectorAll("li").length).toBeGreaterThan(0);
    expect(raiz.querySelector<HTMLInputElement>("#campo-reserva-nome")?.value).toBe("João Souza");
  });
});
