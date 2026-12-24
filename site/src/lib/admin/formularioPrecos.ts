/**
 * Formulário de preços de uma casa (UC-A04). A tela trabalha em REAIS e texto; a API, em CENTAVOS
 * inteiros. A conversão acontece só aqui, na borda, e sem ponto flutuante: o texto "1.250,50" vira
 * 125050 por aritmética de inteiros (a armadilha mais provável da tela é cobrar 100× o preço).
 *
 * As regras de negócio (diária > 0, mínimo ≤ máximo, sobreposição...) NÃO são repetidas: quem decide
 * é `validarConfigPrecos`, a mesma função do servidor. Este arquivo só garante que o texto digitado
 * vira números, e traduz o "campo" dos problemas do domínio para o campo da tela.
 */
import type { DataISO, DiaDaSemana } from "@recanto/shared/datas";
import {
  LIMITE_VALOR_CENTAVOS,
  validarConfigPrecos,
  type ConfigPrecos,
  type PeriodoPreco,
} from "@recanto/shared/precos";

export type TipoDePeriodo = "temporadas" | "feriados";

export interface PeriodoDoFormulario {
  /** Gerado ao adicionar e nunca mais muda: é o rastro do período no histórico (UC-A04, armadilha 2). */
  id: string;
  nome: string;
  inicio: string;
  fim: string;
  diaria: string;
  minNoites: string;
}

export interface FormularioPrecos {
  diariaBase: string;
  diariaFimDeSemana: string;
  diasFimDeSemana: DiaDaSemana[];
  taxaLimpeza: string;
  hospedesInclusos: string;
  capacidadeMaxima: string;
  valorHospedeExtra: string;
  minNoitesPadrao: string;
  maxNoites: string;
  temporadas: PeriodoDoFormulario[];
  feriados: PeriodoDoFormulario[];
}

/** `campo da tela` → mensagem. Períodos usam `temporadas.0.diaria`; erros sem campo próprio vão em `GERAL`. */
export type ErrosDoFormularioPrecos = Record<string, string>;

export const CAMPO_GERAL = "geral";

// ---------------------------------------------------------------------------
// Reais ⇄ centavos
// ---------------------------------------------------------------------------

/** Mais dígitos que isto não cabe em inteiro seguro nem faz sentido numa diária. */
const MAX_DIGITOS_INTEIROS = 9;

const REAIS_COM_MILHAR = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/; // 1.250,50 | 1.250
const REAIS_SIMPLES = /^\d+(,\d{1,2})?$/; // 500 | 500,5 | 500,00
const REAIS_COM_PONTO_DECIMAL = /^\d+\.\d{1,2}$/; // 500.50 (quem digita como no teclado numérico)

/**
 * "500", "500,00", "R$ 1.250,50", "500.5" → centavos. Texto que não é dinheiro devolve
 * `undefined` (a tela pede para corrigir) - nunca um valor adivinhado.
 *
 * "1.500" é mil e quinhentos reais (pontos são milhares em pt-BR); "1.50" é um real e cinquenta.
 */
export function reaisParaCentavos(texto: string): number | undefined {
  const limpo = texto.replace(/R\$/gi, "").replace(/\s/g, "");
  let normalizado: string;
  if (REAIS_COM_MILHAR.test(limpo)) normalizado = limpo.replace(/\./g, "");
  else if (REAIS_SIMPLES.test(limpo)) normalizado = limpo;
  else if (REAIS_COM_PONTO_DECIMAL.test(limpo)) normalizado = limpo.replace(".", ",");
  else return undefined;

  const [inteiros = "", decimais = ""] = normalizado.split(",");
  if (inteiros.length > MAX_DIGITOS_INTEIROS) return undefined;
  return Number(inteiros) * 100 + Number(decimais.padEnd(2, "0"));
}

/** 125050 → "1250,50": o que se edita num campo (sem separador de milhar, que atrapalha a digitação). */
export function centavosParaReais(centavos: number): string {
  const reais = Math.floor(centavos / 100);
  const resto = centavos % 100;
  return `${String(reais)},${String(resto).padStart(2, "0")}`;
}

const INTEIRO = /^\d{1,6}$/;

function contagem(texto: string): number | undefined {
  const limpo = texto.trim();
  return INTEIRO.test(limpo) ? Number(limpo) : undefined;
}

// ---------------------------------------------------------------------------
// Config ⇄ formulário
// ---------------------------------------------------------------------------

function periodoDoFormulario(periodo: PeriodoPreco): PeriodoDoFormulario {
  return {
    id: periodo.id,
    nome: periodo.nome,
    inicio: periodo.inicio,
    fim: periodo.fim,
    diaria: centavosParaReais(periodo.diariaCentavos),
    minNoites: String(periodo.minNoites),
  };
}

/**
 * `ehPadrao`: a casa recém-criada nasce com zeros. Mostrar "0,00" convida a salvar zero;
 * campo em branco obriga a preencher de verdade.
 */
export function formularioDaConfig(config: ConfigPrecos, ehPadrao: boolean): FormularioPrecos {
  const dinheiro = (centavos: number): string => (ehPadrao && centavos === 0 ? "" : centavosParaReais(centavos));
  const numero = (valor: number): string => (ehPadrao && valor === 0 ? "" : String(valor));
  return {
    diariaBase: dinheiro(config.diariaBaseCentavos),
    diariaFimDeSemana: dinheiro(config.diariaFimDeSemanaCentavos),
    diasFimDeSemana: [...config.diasFimDeSemana],
    taxaLimpeza: dinheiro(config.taxaLimpezaCentavos),
    hospedesInclusos: numero(config.hospedesInclusos),
    capacidadeMaxima: numero(config.capacidadeMaxima),
    valorHospedeExtra: dinheiro(config.valorHospedeExtraPorNoiteCentavos),
    minNoitesPadrao: numero(config.minNoitesPadrao),
    maxNoites: numero(config.maxNoites),
    temporadas: config.temporadas.map(periodoDoFormulario),
    feriados: config.feriados.map(periodoDoFormulario),
  };
}

/** Período novo, com `id` que não muda mais. `sorteio` entra por parâmetro para o teste ser determinístico. */
export function periodoVazio(sorteio: () => string = () => crypto.randomUUID().slice(0, 8)): PeriodoDoFormulario {
  return { id: `p-${sorteio()}`, nome: "", inicio: "", fim: "", diaria: "", minNoites: "1" };
}

const ROTULO_DO_PERIODO: Record<TipoDePeriodo, string> = { temporadas: "temporada", feriados: "feriado" };

type ResultadoDeConversao =
  | { ok: true; config: ConfigPrecos }
  | { ok: false; erros: ErrosDoFormularioPrecos };

/**
 * Texto → `ConfigPrecos`. Só checa se cada campo É um número (ou data); se o número faz sentido é
 * assunto de `validarConfigPrecos`. Campo em branco ou ilegível dá erro no próprio campo.
 */
export function configDoFormulario(form: FormularioPrecos): ResultadoDeConversao {
  const erros: ErrosDoFormularioPrecos = {};

  const dinheiro = (campo: string, texto: string): number => {
    const valor = reaisParaCentavos(texto);
    if (valor === undefined) {
      erros[campo] = texto.trim() === "" ? "Informe o valor em reais." : "Use só números, vírgula e ponto. Ex.: 500,00";
      return 0;
    }
    return valor;
  };
  const inteiro = (campo: string, texto: string): number => {
    const valor = contagem(texto);
    if (valor === undefined) {
      erros[campo] = texto.trim() === "" ? "Informe um número." : "Use só números inteiros.";
      return 0;
    }
    return valor;
  };

  const periodos = (tipo: TipoDePeriodo): PeriodoPreco[] =>
    form[tipo].map((periodo, indice) => {
      const campo = (nome: string): string => `${tipo}.${String(indice)}.${nome}`;
      if (periodo.nome.trim() === "") erros[campo("nome")] = `Dê um nome ao ${ROTULO_DO_PERIODO[tipo]}.`;
      if (periodo.inicio === "") erros[campo("inicio")] = "Informe a data de início.";
      if (periodo.fim === "") erros[campo("fim")] = "Informe a data final.";
      return {
        id: periodo.id,
        nome: periodo.nome.trim(),
        inicio: periodo.inicio as DataISO,
        fim: periodo.fim as DataISO,
        diariaCentavos: dinheiro(campo("diaria"), periodo.diaria),
        minNoites: inteiro(campo("minNoites"), periodo.minNoites),
      };
    });

  const config: ConfigPrecos = {
    diariaBaseCentavos: dinheiro("diariaBase", form.diariaBase),
    diariaFimDeSemanaCentavos: dinheiro("diariaFimDeSemana", form.diariaFimDeSemana),
    diasFimDeSemana: [...form.diasFimDeSemana],
    temporadas: periodos("temporadas"),
    feriados: periodos("feriados"),
    minNoitesPadrao: inteiro("minNoitesPadrao", form.minNoitesPadrao),
    maxNoites: inteiro("maxNoites", form.maxNoites),
    taxaLimpezaCentavos: dinheiro("taxaLimpeza", form.taxaLimpeza),
    hospedesInclusos: inteiro("hospedesInclusos", form.hospedesInclusos),
    capacidadeMaxima: inteiro("capacidadeMaxima", form.capacidadeMaxima),
    valorHospedeExtraPorNoiteCentavos: dinheiro("valorHospedeExtra", form.valorHospedeExtra),
  };

  return Object.keys(erros).length > 0 ? { ok: false, erros } : { ok: true, config };
}

// ---------------------------------------------------------------------------
// Validação (a do domínio) traduzida para campos da tela
// ---------------------------------------------------------------------------

const CAMPO_DA_TELA: Record<string, string> = {
  diariaBaseCentavos: "diariaBase",
  diariaFimDeSemanaCentavos: "diariaFimDeSemana",
  taxaLimpezaCentavos: "taxaLimpeza",
  valorHospedeExtraPorNoiteCentavos: "valorHospedeExtra",
  diasFimDeSemana: "diasFimDeSemana",
  hospedesInclusos: "hospedesInclusos",
  maxNoites: "maxNoites",
  minNoitesPadrao: "minNoitesPadrao",
};

/** `feriados.p-ab12.diariaCentavos` → `feriados.0.diaria`. Sem período correspondente, vira erro geral. */
function campoDaTela(campo: string, config: ConfigPrecos): string {
  const direto = CAMPO_DA_TELA[campo];
  if (direto !== undefined) return direto;

  const [tipo, id, atributo] = campo.split(".") as [string, string | undefined, string | undefined];
  if (tipo !== "feriados" && tipo !== "temporadas") return CAMPO_GERAL;
  const indice = config[tipo].findIndex((periodo) => periodo.id === id);
  if (indice < 0) return CAMPO_GERAL;

  const sufixo = atributo === "diariaCentavos" ? "diaria" : atributo === "minNoites" ? "minNoites" : "fim";
  return `${tipo}.${String(indice)}.${sufixo}`;
}

export interface AnaliseDoFormulario {
  /** Só existe quando todo campo é legível e a configuração não tem erro: pode ser salva e simulada. */
  config: ConfigPrecos | undefined;
  erros: ErrosDoFormularioPrecos;
  /** Avisos não bloqueiam: sobreposição, diária 10× a base, período no passado. */
  avisos: string[];
}

/**
 * Tudo que a tela precisa saber do que está digitado. `hoje` entra por parâmetro (período no passado).
 * O primeiro erro de cada campo é o que fica visível.
 */
export function analisarFormulario(form: FormularioPrecos, hoje: DataISO): AnaliseDoFormulario {
  const convertido = configDoFormulario(form);
  if (!convertido.ok) return { config: undefined, erros: convertido.erros, avisos: [] };

  const { config } = convertido;
  const { erros: problemas, avisos } = validarConfigPrecos(config, hoje);
  const erros: ErrosDoFormularioPrecos = {};
  for (const problema of problemas) {
    const campo = campoDaTela(problema.campo, config);
    erros[campo] ??= problema.mensagem;
  }

  // O domínio aceita diária de fim de semana 0 (cobraria as noites de fim de semana de graça).
  // Na tela, deixar em zero com dias marcados é quase certo engano.
  if (config.diasFimDeSemana.length > 0 && config.diariaFimDeSemanaCentavos === 0) {
    erros["diariaFimDeSemana"] ??=
      "Informe a diária de fim de semana (igual à base, se não houver diferença) ou desmarque os dias.";
  }

  return {
    config: Object.keys(erros).length === 0 ? config : undefined,
    erros,
    avisos: avisos.map((aviso) => aviso.mensagem),
  };
}

// ---------------------------------------------------------------------------
// Reajuste em %
// ---------------------------------------------------------------------------

/** Faixa aceita: de -90% a +200%. Fora disso é quase sempre engano de digitação. */
const REAJUSTE_MIN_PONTOS_BASE = -9_000;
const REAJUSTE_MAX_PONTOS_BASE = 20_000;
const PONTOS_BASE_POR_100_PCT = 10_000;

const PERCENTUAL = /^[+-]?\d{1,3}(,\d{1,2})?$/;

/** "10" → 1000; "-5,5" → -550 (centésimos de ponto percentual). Inteiros: sem float na conta. */
export function percentualParaPontosBase(texto: string): number | undefined {
  const limpo = texto.replace(/[\s%]/g, "").replace(".", ",");
  if (!PERCENTUAL.test(limpo)) return undefined;
  const negativo = limpo.startsWith("-");
  const [inteiros = "", decimais = ""] = limpo.replace(/^[+-]/, "").split(",");
  const pontos = (Number(inteiros) * 100 + Number(decimais.padEnd(2, "0"))) * (negativo ? -1 : 1);
  return pontos >= REAJUSTE_MIN_PONTOS_BASE && pontos <= REAJUSTE_MAX_PONTOS_BASE ? pontos : undefined;
}

const reajustar = (centavos: number, pontosBase: number): number =>
  Math.round((centavos * (PONTOS_BASE_POR_100_PCT + pontosBase)) / PONTOS_BASE_POR_100_PCT);

/** Aplica o percentual a todas as DIÁRIAS (base, fim de semana, temporadas, feriados). Taxas e hóspede extra ficam. */
export function reajustarDiarias(config: ConfigPrecos, pontosBase: number): ConfigPrecos {
  const periodo = (p: PeriodoPreco): PeriodoPreco => ({ ...p, diariaCentavos: reajustar(p.diariaCentavos, pontosBase) });
  return {
    ...config,
    diariaBaseCentavos: reajustar(config.diariaBaseCentavos, pontosBase),
    diariaFimDeSemanaCentavos: reajustar(config.diariaFimDeSemanaCentavos, pontosBase),
    temporadas: config.temporadas.map(periodo),
    feriados: config.feriados.map(periodo),
  };
}

export interface LinhaDoReajuste {
  rotulo: string;
  antesCentavos: number;
  depoisCentavos: number;
}

/** A pré-visualização do reajuste: cada diária, antes e depois. */
export function linhasDoReajuste(config: ConfigPrecos, pontosBase: number): LinhaDoReajuste[] {
  const nova = reajustarDiarias(config, pontosBase);
  const linhas: LinhaDoReajuste[] = [
    { rotulo: "Diária base", antesCentavos: config.diariaBaseCentavos, depoisCentavos: nova.diariaBaseCentavos },
    {
      rotulo: "Diária de fim de semana",
      antesCentavos: config.diariaFimDeSemanaCentavos,
      depoisCentavos: nova.diariaFimDeSemanaCentavos,
    },
  ];
  for (const tipo of ["temporadas", "feriados"] as const) {
    config[tipo].forEach((periodo, indice) => {
      linhas.push({
        rotulo: periodo.nome,
        antesCentavos: periodo.diariaCentavos,
        depoisCentavos: nova[tipo][indice]?.diariaCentavos ?? periodo.diariaCentavos,
      });
    });
  }
  return linhas;
}

/** O reajuste só pode ser aplicado se nenhum valor sair do teto de sanidade ou virar zero. */
export function reajusteCabe(linhas: LinhaDoReajuste[]): boolean {
  return linhas.every(
    (linha) => linha.depoisCentavos <= LIMITE_VALOR_CENTAVOS && (linha.antesCentavos === 0 || linha.depoisCentavos > 0),
  );
}
