/** Formulário de preços (UC-A04): reais ⇄ centavos sem float, validação do domínio por campo, reajuste em %. */
import type { ConfigPrecos } from "@recanto/shared/precos";
import { describe, expect, it } from "vitest";

import {
  analisarFormulario,
  centavosParaReais,
  configDoFormulario,
  formularioDaConfig,
  linhasDoReajuste,
  percentualParaPontosBase,
  periodoVazio,
  reaisParaCentavos,
  reajustarDiarias,
  reajusteCabe,
  type FormularioPrecos,
  type PeriodoDoFormulario,
} from "../src/lib/admin/formularioPrecos";

const HOJE = "2026-10-11";

const CONFIG: ConfigPrecos = {
  diariaBaseCentavos: 50_000,
  diariaFimDeSemanaCentavos: 65_000,
  diasFimDeSemana: ["SEX", "SAB"],
  temporadas: [{ id: "ferias", nome: "Férias de julho", inicio: "2027-07-01", fim: "2027-07-31", diariaCentavos: 70_000, minNoites: 3 }],
  feriados: [{ id: "reveillon", nome: "Réveillon", inicio: "2026-12-29", fim: "2027-01-02", diariaCentavos: 120_000, minNoites: 4 }],
  minNoitesPadrao: 2,
  maxNoites: 30,
  taxaLimpezaCentavos: 25_000,
  hospedesInclusos: 6,
  capacidadeMaxima: 8,
  valorHospedeExtraPorNoiteCentavos: 5_000,
};

const primeiro = (periodos: PeriodoDoFormulario[]): PeriodoDoFormulario => periodos[0] as PeriodoDoFormulario;
const formulario = (parcial: Partial<FormularioPrecos> = {}): FormularioPrecos => ({ ...formularioDaConfig(CONFIG, false), ...parcial });

describe("reaisParaCentavos", () => {
  it.each([
    ["500", 50_000],
    ["500,00", 50_000],
    ["0,50", 50],
    ["0,5", 50],
    ["R$ 500,00", 50_000],
    ["1.250,50", 125_050],
    ["1.500", 150_000], // ponto é milhar em pt-BR
    ["1.234.567,89", 123_456_789],
    ["500.50", 50_050], // ponto decimal, como no teclado numérico
    ["  12,3  ", 1_230],
    ["0", 0],
  ])("%s → %s centavos", (texto, esperado) => {
    expect(reaisParaCentavos(texto)).toBe(esperado);
  });

  it.each(["", "   ", "abc", "5,555", "1,2,3", "-5", "1e3", "12.5.3", "R$", "1234567890"])("recusa %j (nunca adivinha)", (texto) => {
    expect(reaisParaCentavos(texto)).toBeUndefined();
  });

  it("não perde centavos por ponto flutuante (0,29 e 1,15 não viram 28 e 114)", () => {
    expect(reaisParaCentavos("0,29")).toBe(29);
    expect(reaisParaCentavos("1,15")).toBe(115);
    expect(reaisParaCentavos("19,99")).toBe(1_999);
  });

  it("o erro clássico: 50000 digitado como reais NÃO vira 500 reais (vira R$ 50.000,00)", () => {
    expect(reaisParaCentavos("50000")).toBe(5_000_000);
  });
});

describe("centavosParaReais", () => {
  it.each([
    [50_000, "500,00"],
    [50, "0,50"],
    [5, "0,05"],
    [125_050, "1250,50"],
    [0, "0,00"],
  ])("%s → %s", (centavos, esperado) => {
    expect(centavosParaReais(centavos)).toBe(esperado);
  });

  it("ida e volta preserva o valor", () => {
    for (const centavos of [0, 1, 99, 100, 12_345, 10_000_000]) {
      expect(reaisParaCentavos(centavosParaReais(centavos))).toBe(centavos);
    }
  });
});

describe("formularioDaConfig / configDoFormulario", () => {
  it("ida e volta devolve a mesma configuração", () => {
    const convertido = configDoFormulario(formularioDaConfig(CONFIG, false));
    expect(convertido).toEqual({ ok: true, config: CONFIG });
  });

  it("casa recém-criada (zeros) abre com campos em branco, não com 0,00", () => {
    const zerada: ConfigPrecos = { ...CONFIG, diariaBaseCentavos: 0, diariaFimDeSemanaCentavos: 0, taxaLimpezaCentavos: 0, valorHospedeExtraPorNoiteCentavos: 0, diasFimDeSemana: [], temporadas: [], feriados: [], minNoitesPadrao: 0, maxNoites: 0 };
    const form = formularioDaConfig(zerada, true);
    expect(form.diariaBase).toBe("");
    expect(form.maxNoites).toBe("");
  });

  it("texto ilegível dá erro no próprio campo, com mensagem diferente para vazio e para lixo", () => {
    const resultado = configDoFormulario(formulario({ diariaBase: "", taxaLimpeza: "abc", maxNoites: "1,5" }));
    expect(resultado.ok).toBe(false);
    if (resultado.ok) return;
    expect(resultado.erros["diariaBase"]).toBe("Informe o valor em reais.");
    expect(resultado.erros["taxaLimpeza"]).toContain("Use só números");
    expect(resultado.erros["maxNoites"]).toBe("Use só números inteiros.");
  });

  it("erros de período apontam para o índice e o campo", () => {
    const form = formulario({ temporadas: [{ ...periodoVazio(() => "x"), nome: "", diaria: "700" }] });
    const resultado = configDoFormulario(form);
    expect(resultado.ok).toBe(false);
    if (resultado.ok) return;
    expect(Object.keys(resultado.erros)).toEqual(expect.arrayContaining(["temporadas.0.nome", "temporadas.0.inicio", "temporadas.0.fim"]));
    expect(resultado.erros["temporadas.0.diaria"]).toBeUndefined();
  });

  it("período novo ganha id estável que não depende do nome", () => {
    const periodo = periodoVazio(() => "abc123");
    expect(periodo.id).toBe("p-abc123");
    expect({ ...periodo, nome: "Outro nome" }.id).toBe("p-abc123");
  });
});

describe("analisarFormulario (a validação é a do domínio)", () => {
  it("configuração válida: devolve a config e nenhum erro", () => {
    const analise = analisarFormulario(formulario(), HOJE);
    expect(analise.erros).toEqual({});
    expect(analise.config).toEqual(CONFIG);
  });

  it("E1: diária base zero", () => {
    const analise = analisarFormulario(formulario({ diariaBase: "0" }), HOJE);
    expect(analise.config).toBeUndefined();
    expect(analise.erros["diariaBase"]).toBe("A diária base precisa ser maior que zero.");
  });

  it("E2: período com fim antes do início marca o campo fim do período certo", () => {
    const base = formulario();
    const analise = analisarFormulario(formulario({ feriados: [{ ...primeiro(base.feriados), inicio: "2027-01-02", fim: "2026-12-29" }] }), HOJE);
    expect(analise.erros["feriados.0.fim"]).toContain("não pode ser antes");
  });

  it("E3: mínimo de noites do período igual a 0", () => {
    const base = formulario();
    const analise = analisarFormulario(formulario({ temporadas: [{ ...primeiro(base.temporadas), minNoites: "0" }] }), HOJE);
    expect(analise.erros["temporadas.0.minNoites"]).toContain("pelo menos 1");
  });

  it("E4: hóspedes inclusos acima da capacidade", () => {
    const analise = analisarFormulario(formulario({ hospedesInclusos: "10" }), HOJE);
    expect(analise.erros["hospedesInclusos"]).toBeDefined();
  });

  it("E5: máximo de noites acima de 60", () => {
    const analise = analisarFormulario(formulario({ maxNoites: "90" }), HOJE);
    expect(analise.erros["maxNoites"]).toContain("60");
  });

  it("valor acima de R$ 100.000,00 é recusado (rede contra reais/centavos trocados)", () => {
    const analise = analisarFormulario(formulario({ diariaBase: "200000" }), HOJE);
    expect(analise.erros["diariaBase"]).toContain("R$ 100.000,00");
  });

  it("E6: feriados sobrepostos salvam, com aviso", () => {
    const base = formulario();
    const outro = { ...primeiro(base.feriados), id: "ano-novo", nome: "Ano Novo", inicio: "2027-01-01", fim: "2027-01-03" };
    const analise = analisarFormulario(formulario({ feriados: [...base.feriados, outro] }), HOJE);
    expect(analise.config).toBeDefined();
    expect(analise.avisos.join(" ")).toContain("se sobrepõem");
  });

  it("E7: diária 10× a base gera aviso e não bloqueia", () => {
    const base = formulario();
    const analise = analisarFormulario(formulario({ temporadas: [{ ...primeiro(base.temporadas), diaria: "6000" }] }), HOJE);
    expect(analise.config).toBeDefined();
    expect(analise.avisos.join(" ")).toContain("10×");
  });

  it("E7: exatamente 10× a base ainda não avisa (o aviso é para MAIS de 10×)", () => {
    const base = formulario();
    expect(analisarFormulario(formulario({ temporadas: [{ ...primeiro(base.temporadas), diaria: "5000" }] }), HOJE).avisos).toEqual([]);
  });

  it("E8: período que já passou gera aviso", () => {
    const base = formulario();
    const analise = analisarFormulario(formulario({ temporadas: [{ ...primeiro(base.temporadas), inicio: "2024-07-01", fim: "2024-07-31" }] }), HOJE);
    expect(analise.config).toBeDefined();
    expect(analise.avisos.join(" ")).toContain("já terminou");
  });

  it("dias de fim de semana marcados com diária de fim de semana zerada é recusado na tela", () => {
    const analise = analisarFormulario(formulario({ diariaFimDeSemana: "0" }), HOJE);
    expect(analise.erros["diariaFimDeSemana"]).toContain("Informe a diária de fim de semana");
  });

  it("sem dias de fim de semana, a diária de fim de semana pode ficar em zero", () => {
    expect(analisarFormulario(formulario({ diariaFimDeSemana: "0", diasFimDeSemana: [] }), HOJE).config).toBeDefined();
  });

  it("campo ilegível: não há config (nada para salvar nem simular)", () => {
    expect(analisarFormulario(formulario({ taxaLimpeza: "x" }), HOJE).config).toBeUndefined();
  });
});

describe("reajuste em %", () => {
  it.each([
    ["10", 1_000],
    ["+10", 1_000],
    ["10%", 1_000],
    ["-5,5", -550],
    ["5.25", 525],
    ["0", 0],
    ["200", 20_000],
    ["-90", -9_000],
  ])("%s → %s", (texto, esperado) => {
    expect(percentualParaPontosBase(texto)).toBe(esperado);
  });

  it.each(["", "abc", "201", "-91", "10,555", "1e2"])("recusa %j", (texto) => {
    expect(percentualParaPontosBase(texto)).toBeUndefined();
  });

  it("caso 19: 10% arredonda cada diária (Math.round), sem tocar em taxas, hóspede extra e ids", () => {
    const nova = reajustarDiarias({ ...CONFIG, diariaBaseCentavos: 33_333, diariaFimDeSemanaCentavos: 12_345 }, 1_000);
    expect(nova.diariaBaseCentavos).toBe(36_666); // 36666,3
    expect(nova.diariaFimDeSemanaCentavos).toBe(13_580); // 13579,5 → 13580
    expect(nova.temporadas[0]?.diariaCentavos).toBe(77_000);
    expect(nova.feriados[0]?.diariaCentavos).toBe(132_000);
    expect(nova.taxaLimpezaCentavos).toBe(CONFIG.taxaLimpezaCentavos);
    expect(nova.valorHospedeExtraPorNoiteCentavos).toBe(CONFIG.valorHospedeExtraPorNoiteCentavos);
    expect(nova.temporadas[0]?.id).toBe("ferias");
  });

  it("redução também arredonda e resultado é sempre inteiro", () => {
    const nova = reajustarDiarias(CONFIG, -550);
    for (const valor of [nova.diariaBaseCentavos, nova.diariaFimDeSemanaCentavos, nova.temporadas[0]?.diariaCentavos ?? 0]) {
      expect(Number.isInteger(valor)).toBe(true);
    }
    expect(nova.diariaBaseCentavos).toBe(47_250);
  });

  it("a pré-visualização lista antes e depois de cada diária, na ordem da tela", () => {
    const linhas = linhasDoReajuste(CONFIG, 1_000);
    expect(linhas.map((l) => l.rotulo)).toEqual(["Diária base", "Diária de fim de semana", "Férias de julho", "Réveillon"]);
    expect(linhas[0]).toEqual({ rotulo: "Diária base", antesCentavos: 50_000, depoisCentavos: 55_000 });
  });

  it("não deixa aplicar se algum valor passaria do teto ou viraria zero", () => {
    expect(reajusteCabe(linhasDoReajuste(CONFIG, 1_000))).toBe(true);
    expect(reajusteCabe(linhasDoReajuste({ ...CONFIG, diariaBaseCentavos: 9_000_000 }, 20_000))).toBe(false);
    expect(reajusteCabe(linhasDoReajuste({ ...CONFIG, diariaBaseCentavos: 4 }, -9_000))).toBe(false);
  });

  it("diária de fim de semana zerada continua zerada (não inventa valor)", () => {
    expect(reajustarDiarias({ ...CONFIG, diariaFimDeSemanaCentavos: 0 }, 1_000).diariaFimDeSemanaCentavos).toBe(0);
    expect(reajusteCabe(linhasDoReajuste({ ...CONFIG, diariaFimDeSemanaCentavos: 0 }, 1_000))).toBe(true);
  });
});
