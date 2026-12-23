// @vitest-environment happy-dom
/**
 * Renderiza o simulador (calendário + hóspedes + cotação) de verdade, num DOM
 * simulado, com `fetch` simulado. Cobre o que as funções puras não alcançam:
 * hooks, efeitos, cliques e o que aparece na tela.
 *
 * Não substitui olhar o site num navegador (foco real, layout, toque).
 */
import type { CasaPublicaDetalhe } from "@recanto/shared";
import { calcularCotacao, ehErroCotacao } from "@recanto/shared/precos";
import { configPrecosDePublicos } from "@recanto/shared/precos-publicos";
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SimuladorDeEstadia } from "../src/components/publico/SimuladorDeEstadia";
import { reiniciarCacheDaConfig } from "../src/lib/api";

const HOJE = "2026-11-10"; // terça-feira
const CASA_ID = "01HQCASA000000000000000001";
const NOITES_OCUPADAS = ["2026-11-17", "2026-11-18", "2026-11-19"];

const CASA = {
  casaId: CASA_ID,
  nome: "Casa do Lago",
  capacidadeMaxima: 8,
  precos: {
    diariaBaseCentavos: 50_000,
    diariaFimDeSemanaCentavos: 65_000,
    diasFimDeSemana: ["SEX", "SAB"],
    taxaLimpezaCentavos: 25_000,
    hospedesInclusos: 6,
    valorHospedeExtraPorNoiteCentavos: 5_000,
    minNoitesPadrao: 2,
    maxNoites: 30,
    periodosEspeciais: [],
  },
} as unknown as CasaPublicaDetalhe;

const CONFIG = { whatsapp: "+5535999999999", antecedenciaMinimaDias: 1, janelaReservaMeses: 12 };

interface Comportamento {
  disponibilidade: "ok" | "falha";
  cotacao: "ok" | "falha" | "regra";
}
let comportamento: Comportamento;
let chamadas: string[];

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status });
}

function fetchFalso(entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(entrada);
  chamadas.push(`${init?.method ?? "GET"} ${url}`);

  if (url === "/api/config-publica") return Promise.resolve(resposta(CONFIG));

  if (url.includes("/disponibilidade")) {
    if (comportamento.disponibilidade === "falha") return Promise.reject(new TypeError("sem rede"));
    const consulta = new URLSearchParams(url.split("?")[1]);
    const de = consulta.get("de") as string;
    const ate = consulta.get("ate") as string;
    // Uma rede de verdade demora: sem isto o estado "carregando" passaria sem ser visto.
    return new Promise((resolver) =>
      setTimeout(
        () => resolver(resposta({ casaId: CASA_ID, de, ate, noitesOcupadas: NOITES_OCUPADAS.filter((n) => n >= de && n <= ate) })),
        60,
      ),
    );
  }

  if (url === "/api/cotacao") {
    if (comportamento.cotacao === "falha") return Promise.reject(new TypeError("sem rede"));
    if (comportamento.cotacao === "regra") {
      return Promise.resolve(resposta({ erro: "MINIMO_NOITES", mensagem: "Mínimo de 9 noites (teste).", detalhes: {} }, 422));
    }
    const pedido = JSON.parse(String(init?.body)) as { checkin: string; checkout: string; hospedes: number };
    const oficial = calcularCotacao(configPrecosDePublicos(CASA.precos, CASA.capacidadeMaxima), {
      ...pedido,
      hoje: HOJE,
      configGeral: CONFIG,
    });
    if (ehErroCotacao(oficial)) return Promise.resolve(resposta(oficial, 422));
    // O servidor "discorda" em 1 real, para provar que o valor dele é o que fica na tela.
    return Promise.resolve(
      resposta({ ...oficial, totalCentavos: oficial.totalCentavos + 100, disponivel: true, noitesIndisponiveis: [], estimativa: true, avisoEstimativa: "x" }),
    );
  }
  return Promise.resolve(resposta({}, 404));
}

let raiz: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); // só o relógio: os temporizadores e promessas ficam reais
  vi.setSystemTime(new Date("2026-11-10T15:00:00-03:00"));
  comportamento = { disponibilidade: "ok", cotacao: "ok" };
  chamadas = [];
  reiniciarCacheDaConfig();
  vi.stubGlobal("fetch", vi.fn(fetchFalso));
  raiz = document.createElement("div");
  document.body.append(raiz);
  render(h(SimuladorDeEstadia, { casa: CASA }), raiz);
});

afterEach(() => {
  render(null, raiz);
  raiz.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function dia(rotuloInicial: string): HTMLButtonElement {
  const botao = [...raiz.querySelectorAll<HTMLButtonElement>("button[data-data]")].find((b) =>
    (b.getAttribute("aria-label") ?? "").startsWith(rotuloInicial),
  );
  if (botao === undefined) throw new Error(`dia não encontrado: ${rotuloInicial}`);
  return botao;
}

/** Um clique de pessoa: a tela se atualiza antes do próximo (o Preact renderiza em lote). */
async function clicar(rotuloInicial: string): Promise<void> {
  dia(rotuloInicial).click();
  await new Promise((resolver) => setTimeout(resolver, 0));
}

const desabilitado = (botao: HTMLButtonElement) => botao.getAttribute("aria-disabled") === "true";
const texto = () => raiz.textContent ?? "";
const calendarioPronto = () => vi.waitFor(() => expect(desabilitado(dia("20 de novembro"))).toBe(false));

describe("simulador de estadia", () => {
  it("enquanto as datas carregam, nenhum dia é clicável; depois, os livres ficam e o ocupado não", async () => {
    await vi.waitFor(() => expect(texto()).toContain("Carregando as datas"));
    expect(desabilitado(dia("20 de novembro"))).toBe(true);

    await calendarioPronto();
    expect(desabilitado(dia("17 de novembro"))).toBe(true);
    expect(dia("17 de novembro").getAttribute("aria-label")).toContain("indisponível");
    expect(desabilitado(dia("20 de novembro"))).toBe(false); // dia da saída da reserva: livre (RN6)
  });

  it("escolher entrada e saída mostra o valor, e o do servidor substitui o local", async () => {
    await calendarioPronto();

    await clicar("20 de novembro");
    await vi.waitFor(() => expect(texto()).toContain("Escolha a data de saída"));
    await clicar("23 de novembro");

    // 20/11 (sex) e 21/11 (sáb) a R$ 650 + 22/11 (dom) a R$ 500 + limpeza R$ 250 = R$ 2.050,00 (6 hóspedes)
    await vi.waitFor(() => expect(texto().replace(/\s/g, " ")).toContain("R$ 2.050,00"));
    expect(texto()).toContain("Valor estimado");

    // 400 ms depois, o servidor responde (com 1 real a mais, de propósito) e ele vence.
    await vi.waitFor(() => expect(texto().replace(/\s/g, " ")).toContain("R$ 2.051,00"), { timeout: 3000 });
    expect(texto()).not.toContain("confirmando");
  });

  it("mudar os hóspedes recalcula o valor local na hora", async () => {
    await calendarioPronto();
    await clicar("20 de novembro");
    await clicar("23 de novembro");
    await vi.waitFor(() => expect(texto().replace(/\s/g, " ")).toContain("R$ 2.050,00"));

    const campo = raiz.querySelector<HTMLInputElement>("#campo-hospedes") as HTMLInputElement;
    campo.value = "7";
    campo.dispatchEvent(new Event("input", { bubbles: true }));

    // 1 hóspede extra × 3 noites × R$ 50 = R$ 150 a mais
    await vi.waitFor(() => expect(texto().replace(/\s/g, " ")).toContain("R$ 2.200,00"));
  });

  it("hóspedes acima da capacidade são limitados, com a explicação (A4)", async () => {
    await calendarioPronto();
    const campo = raiz.querySelector<HTMLInputElement>("#campo-hospedes") as HTMLInputElement;
    campo.value = "20";
    campo.dispatchEvent(new Event("input", { bubbles: true }));

    await vi.waitFor(() => expect(texto()).toContain("Essa casa comporta até 8 pessoas"));
    expect(campo.value).toBe("8");
  });

  it("apagar o campo de hóspedes para digitar outro número não é desfeito na hora", async () => {
    await calendarioPronto();
    const campo = raiz.querySelector<HTMLInputElement>("#campo-hospedes") as HTMLInputElement;

    campo.value = "";
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(campo.value).toBe("");

    campo.value = "4";
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(campo.value).toBe("4");
  });

  it("estadia abaixo do mínimo de noites é recusada localmente, sem chamar o servidor", async () => {
    await calendarioPronto();
    await clicar("20 de novembro");
    await clicar("21 de novembro");

    await vi.waitFor(() => expect(texto()).toContain("noites"));
    await new Promise((r) => setTimeout(r, 700)); // mais que o debounce de 400 ms
    expect(chamadas.some((c) => c.startsWith("POST /api/cotacao"))).toBe(false);
  });

  it("A3: intervalo que atravessa noite ocupada é recusado com aviso e a seleção reinicia", async () => {
    await calendarioPronto();
    await clicar("15 de novembro");
    await clicar("22 de novembro");

    await vi.waitFor(() => expect(texto()).toContain("Há datas ocupadas nesse período"));
    expect(texto()).not.toContain("Valor estimado");
  });

  it("E1 (servidor): se a confirmação falha, o valor local continua e há nota discreta", async () => {
    comportamento.cotacao = "falha";
    await calendarioPronto();
    await clicar("20 de novembro");
    await clicar("23 de novembro");

    await vi.waitFor(() => expect(texto()).toContain("Não conseguimos confirmar o valor agora"), { timeout: 3000 });
    expect(texto().replace(/\s/g, " ")).toContain("R$ 2.050,00");
  });

  it("E3: regra recusada pelo servidor aparece como mensagem, sem sumir com o valor", async () => {
    comportamento.cotacao = "regra";
    await calendarioPronto();
    await clicar("20 de novembro");
    await clicar("23 de novembro");

    await vi.waitFor(() => expect(texto()).toContain("Mínimo de 9 noites (teste)."), { timeout: 3000 });
    expect(texto().replace(/\s/g, " ")).toContain("R$ 2.050,00");
  });

  it("E1 (calendário): API fora do ar deixa os dias desabilitados e oferece tentar de novo", async () => {
    render(null, raiz);
    comportamento.disponibilidade = "falha";
    render(h(SimuladorDeEstadia, { casa: CASA }), raiz);

    await vi.waitFor(() => expect(texto()).toContain("Não conseguimos carregar as datas disponíveis"));
    expect(desabilitado(dia("20 de novembro"))).toBe(true);
    await clicar("20 de novembro");
    expect(texto()).not.toContain("Escolha a data de saída"); // clique ignorado

    comportamento.disponibilidade = "ok";
    const tentar = [...raiz.querySelectorAll("button")].find((b) => b.textContent === "Tentar novamente") as HTMLButtonElement;
    tentar.click();
    await calendarioPronto();
  });

  it("navegar para o mês seguinte busca só o que falta, sem repetir a primeira consulta", async () => {
    await calendarioPronto();
    const antes = chamadas.filter((c) => c.includes("/disponibilidade")).length;

    // Dentro dos 3 meses da primeira consulta: não deve haver nova chamada.
    (raiz.querySelector('button[aria-label="Próximo mês"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(texto()).toContain("dezembro de 2026"));
    expect(chamadas.filter((c) => c.includes("/disponibilidade"))).toHaveLength(antes);
  });

  it("não envia valor em dinheiro na cotação (só casa, datas e hóspedes)", async () => {
    await calendarioPronto();
    await clicar("20 de novembro");
    await clicar("23 de novembro");
    await vi.waitFor(() => expect(chamadas.some((c) => c.startsWith("POST /api/cotacao"))).toBe(true), { timeout: 3000 });

    const chamada = (vi.mocked(fetch).mock.calls as [string, RequestInit?][]).find(([url]) => url === "/api/cotacao");
    expect(Object.keys(JSON.parse(String(chamada?.[1]?.body)) as object).sort()).toEqual(["casaId", "checkin", "checkout", "hospedes"]);
  });
});
