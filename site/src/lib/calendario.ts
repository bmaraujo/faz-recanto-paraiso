/**
 * Regras do calendário de disponibilidade (UC-P02), sem nada de interface.
 *
 * Tudo opera sobre strings `YYYY-MM-DD` com as funções do `shared`: nunca
 * `new Date("2026-11-20")` para comparar dias, porque isso é UTC e, em
 * America/Sao_Paulo, pode virar o dia anterior (armadilha 1 do UC).
 */
import {
  compararDatas,
  DIAS_DA_SEMANA,
  diaDaSemana,
  diferencaEmDias,
  noitesDe,
  somarDias,
  somarMeses,
  type DataISO,
} from "@recanto/shared/datas";

/** A API aceita no máximo 13 meses por consulta; buscamos de 3 em 3 (UC-P02, passo 2 e 8). */
export const MESES_POR_CONSULTA = 3;

export interface JanelaDeReserva {
  /** Primeira data de check-in permitida: hoje + antecedência mínima. */
  primeiroCheckin: DataISO;
  /** Última data de check-in permitida: hoje + janela de reserva (RN5). */
  ultimoCheckin: DataISO;
}

export function calcularJanela(
  hoje: DataISO,
  antecedenciaMinimaDias: number,
  janelaReservaMeses: number,
): JanelaDeReserva {
  return {
    primeiroCheckin: somarDias(hoje, antecedenciaMinimaDias),
    ultimoCheckin: somarMeses(hoje, janelaReservaMeses),
  };
}

export interface Selecao {
  checkin?: DataISO;
  checkout?: DataISO;
}

export interface ContextoDoCalendario {
  /** Noites ocupadas já carregadas (um `Set`: consulta O(1) por célula, armadilha 2). */
  ocupadas: ReadonlySet<DataISO>;
  /**
   * Noites com pré-reserva ainda dentro do prazo (ADR-014). Não impedem o clique: quem
   * escolhe datas assim entra na fila de espera em vez de reservar.
   */
  reservadas: ReadonlySet<DataISO>;
  janela: JanelaDeReserva;
  /** Última data cuja disponibilidade já se conhece; depois dela, nada é selecionável. */
  carregadoAte: DataISO | undefined;
}

// ---------------------------------------------------------------------------
// Grade do mês
// ---------------------------------------------------------------------------

export function primeiroDiaDoMes(data: DataISO): DataISO {
  return `${data.slice(0, 7)}-01`;
}

export function ultimoDiaDoMes(data: DataISO): DataISO {
  return somarDias(somarMeses(primeiroDiaDoMes(data), 1), -1);
}

/** Semanas começando no domingo; `null` preenche o que é de outro mês. */
export function gerarSemanas(primeiroDia: DataISO): (DataISO | null)[][] {
  const diasNoMes = diferencaEmDias(primeiroDia, somarMeses(primeiroDia, 1));
  const recuo = DIAS_DA_SEMANA.indexOf(diaDaSemana(primeiroDia));

  const celulas: (DataISO | null)[] = [
    ...Array.from({ length: recuo }, () => null),
    ...Array.from({ length: diasNoMes }, (_, indice) => somarDias(primeiroDia, indice)),
  ];
  while (celulas.length % 7 !== 0) celulas.push(null);

  return Array.from({ length: celulas.length / 7 }, (_, semana) => celulas.slice(semana * 7, semana * 7 + 7));
}

// ---------------------------------------------------------------------------
// Estado de cada dia
// ---------------------------------------------------------------------------

export type EstadoDoDia = "FORA_DA_JANELA" | "OCUPADO" | "RESERVADO" | "LIVRE";

/** "Estado" aqui é sobre a NOITE que começa naquele dia. */
export function estadoDoDia(data: DataISO, contexto: ContextoDoCalendario): EstadoDoDia {
  const { janela, ocupadas, reservadas } = contexto;
  if (compararDatas(data, janela.primeiroCheckin) < 0 || compararDatas(data, janela.ultimoCheckin) > 0) {
    return "FORA_DA_JANELA";
  }
  // Ocupado vence reservado: se o dado vier nas duas listas, o lado seguro é "ocupado".
  if (ocupadas.has(data)) return "OCUPADO";
  return reservadas.has(data) ? "RESERVADO" : "LIVRE";
}

/**
 * Dia de transição (RN6): a noite anterior é ocupada mas a deste dia está livre. Ele
 * É selecionável como check-in — uma reserva que termina no dia 20 não impede outra
 * que começa no dia 20. A interface o desenha com meia célula marcada.
 */
export function ehDiaDeSaida(data: DataISO, contexto: ContextoDoCalendario): boolean {
  return (
    estadoDoDia(data, contexto) === "LIVRE" &&
    (contexto.ocupadas.has(somarDias(data, -1)) || contexto.reservadas.has(somarDias(data, -1)))
  );
}

function conhecido(data: DataISO, contexto: ContextoDoCalendario): boolean {
  return contexto.carregadoAte !== undefined && compararDatas(data, contexto.carregadoAte) <= 0;
}

/** Escolhendo o check-in (nada marcado, ou intervalo já completo que será refeito). */
function escolhendoEntrada(selecao: Selecao): boolean {
  return selecao.checkin === undefined || selecao.checkout !== undefined;
}

/**
 * O dia pode receber clique? Falha fecha: sem disponibilidade carregada, **nada** é
 * clicável (E1/E2: mostrar tudo livre por não saber é o erro que o UC proíbe).
 */
export function podeClicar(data: DataISO, selecao: Selecao, contexto: ContextoDoCalendario): boolean {
  if (!conhecido(data, contexto)) return false;

  const estado = estadoDoDia(data, contexto);
  // Noite reservada também recebe clique: é o caminho para a fila de espera.
  const selecionavel = estado === "LIVRE" || estado === "RESERVADO";
  if (escolhendoEntrada(selecao)) return selecionavel;

  // Escolhendo a saída: qualquer dia depois do check-in serve (inclusive um com noite
  // ocupada, que vira a saída — RN6; e um intervalo com noite ocupada no meio é
  // recusado com aviso no clique). Antes ou no próprio check-in: só para recomeçar.
  const checkin = selecao.checkin as DataISO;
  return compararDatas(data, checkin) > 0 || selecionavel;
}

// ---------------------------------------------------------------------------
// Seleção
// ---------------------------------------------------------------------------

export type AvisoDoCalendario = "OCUPADO_NO_PERIODO";

export interface ResultadoDoClique {
  selecao: Selecao;
  aviso?: AvisoDoCalendario;
}

export function resolverClique(selecao: Selecao, data: DataISO, contexto: ContextoDoCalendario): ResultadoDoClique {
  if (!podeClicar(data, selecao, contexto)) return { selecao };
  if (escolhendoEntrada(selecao)) return { selecao: { checkin: data } };

  const checkin = selecao.checkin as DataISO;
  const ordem = compararDatas(data, checkin);

  if (ordem === 0) return { selecao }; // A2: estadia de zero noite não existe
  if (ordem < 0) return { selecao: { checkin: data } }; // A1: recomeça com o novo check-in

  // A3: o intervalo não pode atravessar noite ocupada. O dia da saída em si não conta.
  const atravessaOcupada = noitesDe(checkin, data).some((noite) => contexto.ocupadas.has(noite));
  if (atravessaOcupada) return { selecao: {}, aviso: "OCUPADO_NO_PERIODO" };

  return { selecao: { checkin, checkout: data } };
}

/**
 * O que a seleção completa significa: `RESERVAR` (tudo livre) ou `FILA` (alguma noite está
 * reservada por outra pessoa). Uma seleção com noite ocupada nunca existe: `resolverClique`
 * a recusa.
 */
export type ModoDaSelecao = "RESERVAR" | "FILA";

export function modoDaSelecao(selecao: Selecao, contexto: ContextoDoCalendario): ModoDaSelecao | undefined {
  if (selecao.checkin === undefined || selecao.checkout === undefined) return undefined;
  return noitesDe(selecao.checkin, selecao.checkout).some((noite) => contexto.reservadas.has(noite)) ? "FILA" : "RESERVAR";
}

// ---------------------------------------------------------------------------
// Carregamento por pedaços
// ---------------------------------------------------------------------------

export interface IntervaloDeConsulta {
  de: DataISO;
  ate: DataISO;
}

/** Primeira consulta: de hoje a hoje + 3 meses (UC-P02, passo 2). */
export function primeiraConsulta(hoje: DataISO): IntervaloDeConsulta {
  return { de: hoje, ate: somarMeses(hoje, MESES_POR_CONSULTA) };
}

/**
 * O que buscar para que `precisaAte` fique coberto, dado o que já foi carregado;
 * `undefined` se já está. Continua exatamente onde a última consulta parou, para os
 * pedaços se acumularem sem buraco nem sobreposição.
 */
export function proximaConsulta(carregadoAte: DataISO, precisaAte: DataISO): IntervaloDeConsulta | undefined {
  if (compararDatas(precisaAte, carregadoAte) <= 0) return undefined;
  const de = somarDias(carregadoAte, 1);
  return { de, ate: somarMeses(de, MESES_POR_CONSULTA) };
}

// ---------------------------------------------------------------------------
// URL (A5) e textos
// ---------------------------------------------------------------------------

const PADRAO_DATA = /^\d{4}-\d{2}-\d{2}$/;

/** `?checkin=2026-11-20&checkout=2026-11-23`. Qualquer coisa inválida vira "sem seleção". */
export function lerSelecaoDaUrl(consulta: string): Selecao {
  const parametros = new URLSearchParams(consulta);
  const checkin = parametros.get("checkin");
  const checkout = parametros.get("checkout");
  if (checkin === null || checkout === null) return {};
  if (!PADRAO_DATA.test(checkin) || !PADRAO_DATA.test(checkout)) return {};

  try {
    // `noitesDe` valida as duas datas (inclusive "30 de fevereiro") e a ordem.
    if (noitesDe(checkin, checkout).length === 0) return {};
  } catch {
    return {};
  }
  return { checkin, checkout };
}

const NOMES_DOS_MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

export function nomeDoMes(data: DataISO): string {
  return NOMES_DOS_MESES[Number(data.slice(5, 7)) - 1] as string;
}

/** "20 de novembro de 2026" */
export function dataPorExtenso(data: DataISO): string {
  return `${Number(data.slice(8, 10))} de ${nomeDoMes(data)} de ${data.slice(0, 4)}`;
}

/** Rótulo de acessibilidade da célula: `"20 de novembro de 2026, indisponível"`. */
export function rotuloDoDia(data: DataISO, estado: EstadoDoDia, selecionado: boolean): string {
  const situacao =
    estado === "OCUPADO"
      ? "indisponível"
      : estado === "RESERVADO"
        ? "reservado, aguardando confirmação"
        : estado === "FORA_DA_JANELA"
          ? "fora do período de reservas"
          : "disponível";
  return `${dataPorExtenso(data)}, ${situacao}${selecionado ? ", selecionado" : ""}`;
}
