// @vitest-environment happy-dom
/**
 * A aba "Preços" (UC-A04) contra uma API falsa: carregar, digitar em reais, validar, salvar em
 * centavos, conflito de versão, simulador e reajuste em %.
 */
import type { Casa } from "@recanto/shared";
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";

import { assentar, botao, digitar, erroDeApi, esperar, guardarSessaoDeAdmin, json, simularRede, type ChamadaDeRede, type Rota } from "./apoio-admin";

const ID = "01HQAAAAAAAAAAAAAAAAAAAAAA";

const CASA: Casa = {
  casaId: ID,
  slug: "casa-do-lago",
  nome: "Casa do Lago",
  status: "RASCUNHO",
  ordem: 10,
  destaque: false,
  resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
  descricao: "## Sobre a casa\n\nUma casa de madeira, com varanda para o lago e espaço para toda a família.",
  capacidadeMaxima: 8,
  hospedesInclusos: 6,
  quartos: 3,
  banheiros: 2,
  camas: [],
  comodidades: [],
  localizacao: { enderecoPublico: "Zona rural, Município X - UF" },
  fotos: [],
  tokenIcal: "token",
  publicacaoPendente: false,
  versao: 3,
  criadoEm: "2026-10-01T10:00:00-03:00",
  atualizadoEm: "2026-10-11T18:04:00-03:00",
  atualizadoPor: "sub-1",
};

const SALVOS = {
  diariaBaseCentavos: 50_000,
  diariaFimDeSemanaCentavos: 65_000,
  diasFimDeSemana: ["SEX", "SAB"],
  temporadas: [{ id: "ferias", nome: "Férias de julho", inicio: "2099-07-01", fim: "2099-07-31", diariaCentavos: 70_000, minNoites: 3 }],
  feriados: [],
  minNoitesPadrao: 2,
  maxNoites: 30,
  taxaLimpezaCentavos: 25_000,
  hospedesInclusos: 6,
  capacidadeMaxima: 8,
  valorHospedeExtraPorNoiteCentavos: 5_000,
};
const ZERADOS = { ...SALVOS, diariaBaseCentavos: 0, diariaFimDeSemanaCentavos: 0, diasFimDeSemana: [], temporadas: [], taxaLimpezaCentavos: 0, valorHospedeExtraPorNoiteCentavos: 0, minNoitesPadrao: 0, maxNoites: 0, hospedesInclusos: 0, capacidadeMaxima: 0 };

let raiz: HTMLElement;
// `Intl` separa "R$" do valor com espaço não-quebrável; nos testes tudo vira espaço comum.
const texto = () => (raiz.textContent ?? "").replace(/\s/g, " ");
const botaoPorRotulo = (rotulo: string) => raiz.querySelector<HTMLButtonElement>(`button[aria-label="${rotulo}"]`) as HTMLButtonElement;
const valorDe = (id: string) => (document.getElementById(id) as HTMLInputElement).value;

function rotasDe(opcoes: { precos?: object; versao?: number; put?: () => Response; simular?: (c: ChamadaDeRede) => Response }): Rota[] {
  return [
    (c) => (c.metodo === "GET" && c.caminho === `/api/admin/casas/${ID}` ? json(CASA) : undefined),
    (c) =>
      c.metodo === "GET" && c.caminho === `/api/admin/casas/${ID}/precos`
        ? json({ ...(opcoes.precos ?? SALVOS), versao: opcoes.versao ?? 7, valido: true, avisos: [] })
        : undefined,
    (c) => (c.metodo === "PUT" && c.caminho.endsWith("/precos") ? (opcoes.put?.() ?? json({ precos: { ...(c.corpo as object), versao: 8 }, avisos: [], reservasFuturasAfetadas: 0, publicacaoPendente: true })) : undefined),
    (c) => (c.metodo === "POST" && c.caminho.endsWith("/precos/validar") ? (opcoes.simular?.(c) ?? json({ valido: true, erros: [], avisos: [], cotacao: null, erroCotacao: null })) : undefined),
  ];
}

async function abrirPrecos(rotas: Rota[]): Promise<ChamadaDeRede[]> {
  const chamadas = simularRede(rotas);
  window.history.replaceState(null, "", `/admin/casas/${ID}`);
  render(h(AppAdmin, {}), raiz);
  await esperar(() => texto().includes("Salvar alterações"), () => texto());
  botao(raiz, "Preços").click();
  await esperar(() => texto().includes("Salvar preços"), () => texto());
  return chamadas;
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

describe("abrir", () => {
  it("casa nova não tem a aba; a casa salva tem", async () => {
    simularRede([]);
    window.history.replaceState(null, "", "/admin/casas/nova");
    render(h(AppAdmin, {}), raiz);
    await esperar(() => texto().includes("Criar casa"), () => texto());
    expect([...raiz.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim())).not.toContain("Preços");
  });

  it("a aba fica fora do formulário da casa: Enter num preço não salva a casa", async () => {
    await abrirPrecos(rotasDe({}));
    const formDaCasa = raiz.querySelector("form.formulario-casa") as HTMLFormElement;
    const formDosPrecos = document.getElementById("painel-precos")?.querySelector("form") as HTMLFormElement;
    expect(formDaCasa).not.toBe(formDosPrecos);
    expect(formDaCasa.contains(formDosPrecos)).toBe(false);
    expect(formDaCasa.hidden).toBe(true);
  });

  it("nenhum id se repete na tela (capacidade e hóspedes existem na aba da casa e na de preços)", async () => {
    await abrirPrecos(rotasDe({}));
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it("só consulta os preços quando o admin abre a aba", async () => {
    const chamadas = simularRede(rotasDe({}));
    window.history.replaceState(null, "", `/admin/casas/${ID}`);
    render(h(AppAdmin, {}), raiz);
    await esperar(() => texto().includes("Salvar alterações"), () => texto());
    await assentar(); // dá tempo de um carregamento indevido acontecer
    expect(chamadas.some((c) => c.caminho.endsWith("/precos"))).toBe(false);
    botao(raiz, "Preços").click();
    await esperar(() => chamadas.some((c) => c.caminho.endsWith("/precos")), () => texto());
  });

  it("mostra os valores salvos em reais, com R$ e sem centavos soltos", async () => {
    await abrirPrecos(rotasDe({}));
    expect(valorDe("campo-precos-diariaBase")).toBe("500,00");
    expect(valorDe("campo-precos-diariaFimDeSemana")).toBe("650,00");
    expect(valorDe("campo-precos-taxaLimpeza")).toBe("250,00");
    expect(valorDe("campo-temporadas-0-diaria")).toBe("700,00");
    expect(valorDe("campo-precos-maxNoites")).toBe("30");
    expect((document.getElementById("painel-precos") as HTMLElement).querySelectorAll(".campo__prefixo").length).toBeGreaterThan(3);
  });

  it("casa sem preços (versão 0): campos de dinheiro em branco, capacidade vem do cadastro da casa", async () => {
    await abrirPrecos(rotasDe({ precos: ZERADOS, versao: 0 }));
    expect(texto()).toContain("ainda não tem preços");
    expect(valorDe("campo-precos-diariaBase")).toBe("");
    expect(valorDe("campo-precos-capacidadeMaxima")).toBe("8");
    expect(valorDe("campo-precos-hospedesInclusos")).toBe("6");
  });

  it("falha ao carregar: erro com saída, e tentar de novo funciona", async () => {
    let falhar = true;
    simularRede([(c) => (falhar && c.caminho.endsWith("/precos") ? erroDeApi(500, "ERRO", "x") : undefined), ...rotasDe({})]);
    window.history.replaceState(null, "", `/admin/casas/${ID}`);
    render(h(AppAdmin, {}), raiz);
    await esperar(() => texto().includes("Salvar alterações"), () => texto());
    botao(raiz, "Preços").click();
    await esperar(() => texto().includes("Tentar novamente"), () => texto());
    expect(texto()).not.toContain("Salvar preços");
    falhar = false;
    botao(raiz, "Tentar novamente").click();
    await esperar(() => texto().includes("Salvar preços"), () => texto());
  });
});

describe("salvar", () => {
  it("envia CENTAVOS inteiros (500 → 50000) com a versão lida, e confirma", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    digitar("campo-precos-diariaBase", "520,50");
    digitar("campo-precos-taxaLimpeza", "R$ 1.000");
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => chamadas.some((c) => c.metodo === "PUT"), () => texto());

    const corpo = chamadas.find((c) => c.metodo === "PUT")?.corpo as Record<string, unknown>;
    expect(corpo["diariaBaseCentavos"]).toBe(52_050);
    expect(corpo["taxaLimpezaCentavos"]).toBe(100_000);
    expect(corpo["versao"]).toBe(7);
    expect(Object.values(corpo).filter((v) => typeof v === "number").every(Number.isInteger)).toBe(true);
    await esperar(() => texto().includes("Preços salvos"), () => texto());
    expect(texto()).toContain("mantêm o valor combinado");
  });

  it("depois de salvar, o próximo salvamento usa a versão nova", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    digitar("campo-precos-diariaBase", "510");
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => texto().includes("Preços salvos"), () => texto());
    digitar("campo-precos-diariaBase", "520");
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => chamadas.filter((c) => c.metodo === "PUT").length === 2, () => texto());
    expect((chamadas.filter((c) => c.metodo === "PUT")[1]?.corpo as Record<string, unknown>)["versao"]).toBe(8);
  });

  it("salvar marca a casa como 'a publicar' (RN13) sem mudar a versão dela", async () => {
    await abrirPrecos(rotasDe({}));
    expect(texto()).not.toContain("ainda não foram publicadas");
    digitar("campo-precos-diariaBase", "510");
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => texto().includes("ainda não foram publicadas"), () => texto());
  });

  it("erro de regra não vai ao servidor: marca o campo e leva o foco até ele", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    digitar("campo-precos-diariaBase", "0");
    await assentar();
    expect(texto()).not.toContain("maior que zero"); // antes de tentar salvar a tela não grita
    botao(raiz, "Salvar preços").click();
    await esperar(() => texto().includes("A diária base precisa ser maior que zero."), () => texto());
    expect(chamadas.some((c) => c.metodo === "PUT")).toBe(false);
    await esperar(() => document.activeElement?.id === "campo-precos-diariaBase", () => `foco em #${document.activeElement?.id ?? ""}`);
  });

  it("campo em branco ou ilegível também bloqueia, dizendo o que fazer", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    digitar("campo-precos-taxaLimpeza", "dez reais");
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => texto().includes("Use só números, vírgula e ponto"), () => texto());
    expect(chamadas.some((c) => c.metodo === "PUT")).toBe(false);
  });

  it("aviso (diária 10× a base) aparece sem bloquear o salvamento", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    digitar("campo-temporadas-0-diaria", "9000");
    await assentar();
    expect(texto()).toContain("não impede de salvar");
    expect(texto()).toContain("10×");
    botao(raiz, "Salvar preços").click();
    await esperar(() => chamadas.some((c) => c.metodo === "PUT"), () => texto());
  });

  it("409: explica, oferece recarregar e não perde a tela até o admin decidir", async () => {
    const chamadas = await abrirPrecos(rotasDe({ put: () => erroDeApi(409, "CONFLITO_VERSAO", "Os preços foram alterados em outra aba.") }));
    digitar("campo-precos-diariaBase", "999");
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => texto().includes("alterados em outra aba"), () => texto());
    expect(valorDe("campo-precos-diariaBase")).toBe("999");
    const antes = chamadas.filter((c) => c.metodo === "GET" && c.caminho.endsWith("/precos")).length;
    botao(raiz, "Recarregar preços").click();
    await esperar(() => valorDe("campo-precos-diariaBase") === "500,00", () => texto());
    expect(chamadas.filter((c) => c.metodo === "GET" && c.caminho.endsWith("/precos")).length).toBe(antes + 1);
  });

  it("falha de rede ao salvar: erro com 'Tentar novamente' e nada se perde", async () => {
    await abrirPrecos(rotasDe({ put: () => erroDeApi(500, "ERRO", "x") }));
    digitar("campo-precos-diariaBase", "999");
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => texto().includes("Tentar novamente"), () => texto());
    expect(valorDe("campo-precos-diariaBase")).toBe("999");
  });

  it("dias de fim de semana: marcar e desmarcar vai para o corpo, na ordem da semana", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    const caixas = [...document.querySelectorAll<HTMLInputElement>(".dias-da-semana input")];
    const dom = caixas[0] as HTMLInputElement;
    dom.checked = true;
    dom.dispatchEvent(new Event("change", { bubbles: true }));
    await assentar();
    const sexta = caixas[5] as HTMLInputElement;
    sexta.checked = false;
    sexta.dispatchEvent(new Event("change", { bubbles: true }));
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => chamadas.some((c) => c.metodo === "PUT"), () => texto());
    expect((chamadas.find((c) => c.metodo === "PUT")?.corpo as Record<string, unknown>)["diasFimDeSemana"]).toEqual(["DOM", "SAB"]);
  });
});

describe("temporadas e feriados", () => {
  it("adicionar gera um período com id estável; remover tira só aquele", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    botao(raiz, "Adicionar feriado").click();
    await assentar();
    digitar("campo-feriados-0-nome", "Réveillon");
    digitar("campo-feriados-0-inicio", "2099-12-29");
    digitar("campo-feriados-0-fim", "2100-01-02");
    digitar("campo-feriados-0-diaria", "1200");
    digitar("campo-feriados-0-minNoites", "4");
    await assentar();
    botaoPorRotulo("Remover temporada Férias de julho").click();
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => chamadas.some((c) => c.metodo === "PUT"), () => texto());

    const corpo = chamadas.find((c) => c.metodo === "PUT")?.corpo as { feriados: Array<Record<string, unknown>>; temporadas: unknown[] };
    expect(corpo.temporadas).toEqual([]);
    expect(corpo.feriados).toHaveLength(1);
    expect(corpo.feriados[0]).toMatchObject({ nome: "Réveillon", inicio: "2099-12-29", fim: "2100-01-02", diariaCentavos: 120_000, minNoites: 4 });
    expect(String(corpo.feriados[0]?.["id"])).toMatch(/^p-/);
  });

  it("período novo em branco bloqueia o salvamento com erro no campo certo", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    botao(raiz, "Adicionar temporada").click();
    await assentar();
    botao(raiz, "Salvar preços").click();
    await esperar(() => texto().includes("Dê um nome ao temporada") || texto().includes("Dê um nome"), () => texto());
    expect(chamadas.some((c) => c.metodo === "PUT")).toBe(false);
  });
});

describe("simulador", () => {
  const hospedes = () => digitar("campo-simulacao-hospedes", "7");
  const cotacao = {
    noites: 2, subtotalDiariasCentavos: 130_000, acrescimoHospedesCentavos: 0, descontoCentavos: 0, taxaLimpezaCentavos: 25_000, totalCentavos: 155_000, minNoitesExigido: 2,
    detalhamento: [
      { tipo: "NOITE", data: "2099-11-20", tarifa: "FIM_DE_SEMANA", rotulo: "Sex", valorCentavos: 65_000 },
      { tipo: "NOITE", data: "2099-11-21", tarifa: "FIM_DE_SEMANA", rotulo: "Sáb", valorCentavos: 65_000 },
      { tipo: "TAXA_LIMPEZA", rotulo: "Taxa de limpeza", valorCentavos: 25_000 },
    ],
  };

  it("com a estadia preenchida, simula com a configuração DA TELA (não salva) e mostra o total", async () => {
    const chamadas = await abrirPrecos(rotasDe({ simular: () => json({ valido: true, erros: [], avisos: [], cotacao, erroCotacao: null }) }));
    digitar("campo-precos-diariaBase", "777");
    digitar("campo-simulacao-checkin", "2099-11-20");
    digitar("campo-simulacao-checkout", "2099-11-22");
    hospedes();
    await assentar();
    await esperar(() => texto().includes("R$ 1.550,00"), () => texto());

    const pedido = chamadas.filter((c) => c.caminho.endsWith("/precos/validar")).at(-1)?.corpo as Record<string, unknown>;
    expect(pedido["diariaBaseCentavos"]).toBe(77_700);
    expect(pedido["simulacao"]).toEqual({ checkin: "2099-11-20", checkout: "2099-11-22", hospedes: 7 });
    expect(chamadas.some((c) => c.metodo === "PUT")).toBe(false); // simular nunca salva
    expect(texto()).toContain("Taxa de limpeza");
  });

  it("estadia que o servidor recusa (ex.: mínimo de noites) aparece como aviso, não como erro de tela", async () => {
    await abrirPrecos(rotasDe({ simular: () => json({ valido: true, erros: [], avisos: [], cotacao: null, erroCotacao: { erro: "MINIMO_NOITES", mensagem: "O mínimo é de 2 noites." } }) }));
    digitar("campo-simulacao-checkin", "2099-11-20");
    digitar("campo-simulacao-checkout", "2099-11-21");
    hospedes();
    await assentar();
    await esperar(() => texto().includes("O mínimo é de 2 noites."), () => texto());
  });

  it("não simula enquanto a estadia está incompleta ou o check-out não é depois do check-in", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    digitar("campo-simulacao-checkin", "2099-11-22");
    digitar("campo-simulacao-checkout", "2099-11-20");
    hospedes();
    await assentar();
    await new Promise((r) => setTimeout(r, 500));
    expect(chamadas.some((c) => c.caminho.endsWith("/precos/validar"))).toBe(false);
  });

  it("não simula com a configuração inválida", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    digitar("campo-precos-diariaBase", "0");
    digitar("campo-simulacao-checkin", "2099-11-20");
    digitar("campo-simulacao-checkout", "2099-11-22");
    hospedes();
    await assentar();
    await new Promise((r) => setTimeout(r, 500));
    expect(chamadas.some((c) => c.caminho.endsWith("/precos/validar"))).toBe(false);
    expect(texto()).toContain("Corrija os campos");
  });

  it("resposta antiga nunca sobrescreve a mais nova", async () => {
    let n = 0;
    const lenta = { ...cotacao, totalCentavos: 111_100 };
    const rapida = { ...cotacao, totalCentavos: 222_200 };
    await abrirPrecos(
      rotasDe({
        simular: () => {
          n += 1;
          if (n === 1) return new Promise<Response>((r) => setTimeout(() => r(json({ valido: true, erros: [], avisos: [], cotacao: lenta, erroCotacao: null })), 700)) as never;
          return json({ valido: true, erros: [], avisos: [], cotacao: rapida, erroCotacao: null });
        },
      }),
    );
    digitar("campo-simulacao-checkin", "2099-11-20");
    digitar("campo-simulacao-checkout", "2099-11-22");
    hospedes();
    await esperar(() => n === 1, () => texto());
    digitar("campo-precos-diariaBase", "888"); // muda a configuração enquanto a 1ª resposta não chegou
    await esperar(() => texto().includes("R$ 2.222,00"), () => texto());
    await new Promise((r) => setTimeout(r, 800));
    expect(texto()).toContain("R$ 2.222,00");
    expect(texto()).not.toContain("R$ 1.111,00");
  });
});

describe("reajuste em %", () => {
  it("mostra antes e depois, só altera a tela ao confirmar e não salva", async () => {
    const chamadas = await abrirPrecos(rotasDe({}));
    botao(raiz, "Reajustar em %").click();
    await assentar();
    digitar("campo-reajuste", "10");
    await assentar();
    expect(texto()).toContain("R$ 500,00");
    expect(texto()).toContain("R$ 550,00");
    expect(valorDe("campo-precos-diariaBase")).toBe("500,00"); // ainda não mudou

    botao(raiz, "Aplicar na tela").click();
    await assentar();
    expect(valorDe("campo-precos-diariaBase")).toBe("550,00");
    expect(valorDe("campo-precos-diariaFimDeSemana")).toBe("715,00");
    expect(valorDe("campo-temporadas-0-diaria")).toBe("770,00");
    expect(valorDe("campo-precos-taxaLimpeza")).toBe("250,00");
    expect(chamadas.some((c) => c.metodo === "PUT")).toBe(false);
    expect(texto()).toContain("Há alterações não salvas");
  });

  it("cancelar não muda nada; percentual inválido não deixa aplicar", async () => {
    await abrirPrecos(rotasDe({}));
    botao(raiz, "Reajustar em %").click();
    await assentar();
    digitar("campo-reajuste", "abc");
    await assentar();
    expect(texto()).toContain("Informe um percentual válido");
    expect(botao(raiz, "Aplicar na tela").disabled).toBe(true);
    botao(raiz, "Cancelar").click();
    await assentar();
    expect(valorDe("campo-precos-diariaBase")).toBe("500,00");
  });

  it("com campo inválido na tela, o reajuste fica desabilitado", async () => {
    await abrirPrecos(rotasDe({}));
    digitar("campo-precos-taxaLimpeza", "xx");
    await assentar();
    expect(botao(raiz, "Reajustar em %").disabled).toBe(true);
  });
});
