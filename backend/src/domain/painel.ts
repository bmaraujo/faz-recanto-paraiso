/**
 * Regras do dashboard (UC-A18, RN3 a RN9): funções puras. "Hoje" vem sempre de fora, já em
 * `America/Sao_Paulo`.
 */
import {
  diferencaEmDias,
  noitesDe,
  noitesDePeriodoInclusivo,
  somarDias,
  somarMeses,
  type DataISO,
  type PeriodoPreco,
  type ResumoDaProcura,
  type SituacaoHoje,
} from "@recanto/shared";

export const DIAS_DE_ANTECEDENCIA_DO_AVISO = 60;
export const DIAS_DAS_PROXIMAS_LOCACOES = 90;
export const MESES_DE_HISTORICO = 24;
export const MESES_PARA_USAR_HISTORICO = 12;
export const FATOR_DE_MES_MOVIMENTADO = 1.5;
export const DATAS_MAIS_PEDIDAS = 10;

export interface ReservaDoPainel {
  casaId: string;
  status: string;
  checkin: DataISO;
  checkout: DataISO;
  noites: DataISO[];
  expiraEm?: string;
}

export interface PedidoDeProcura {
  casaId: string;
  checkin: DataISO;
  checkout: DataISO;
  criadoEm: string;
}

/** `CONFIRMADA` e `CONCLUIDA` são locação fechada; o resto não ocupa o calendário de ninguém. */
export const ehLocacao = (reserva: ReservaDoPainel): boolean =>
  reserva.status === "CONFIRMADA" || reserva.status === "CONCLUIDA";

export const estaExpirada = (reserva: ReservaDoPainel, agora: Date): boolean =>
  reserva.expiraEm !== undefined && new Date(reserva.expiraEm) <= agora;

const cobre = (reserva: ReservaDoPainel, data: DataISO): boolean => reserva.checkin <= data && data < reserva.checkout;

/** RN3: locação vence bloqueio, que vence pedido pendente. No dia do check-out a casa já está livre. */
export function situacaoDaCasa(
  reservas: readonly ReservaDoPainel[],
  bloqueios: readonly { inicio: DataISO; fim: DataISO; motivo: string }[],
  hoje: DataISO,
  agora: Date,
): { situacao: SituacaoHoje; ate?: DataISO; motivo?: string } {
  const locacao = reservas.find((r) => ehLocacao(r) && cobre(r, hoje));
  if (locacao !== undefined) return { situacao: "ALUGADA", ate: locacao.checkout };

  const bloqueio = bloqueios.find((b) => b.inicio <= hoje && hoje <= b.fim);
  if (bloqueio !== undefined) return { situacao: "BLOQUEADA", ate: bloqueio.fim, motivo: bloqueio.motivo };

  const pendente = reservas.find((r) => r.status === "SOLICITADA" && !estaExpirada(r, agora) && cobre(r, hoje));
  return pendente === undefined ? { situacao: "LIVRE" } : { situacao: "AGUARDANDO", ate: pendente.checkout };
}

export function proximasLocacoes<T extends ReservaDoPainel>(reservas: readonly T[], hoje: DataISO): T[] {
  const limite = somarDias(hoje, DIAS_DAS_PROXIMAS_LOCACOES);
  return reservas
    .filter((r) => r.status === "CONFIRMADA" && r.checkout > hoje && r.checkin <= limite)
    .sort((a, b) => a.checkin.localeCompare(b.checkin));
}

export function diasDoMes(mes: string): DataISO[] {
  const primeiro = `${mes}-01`;
  return noitesDe(primeiro, somarMeses(primeiro, 1));
}

/** Noites do mês tomadas por locações da casa (sem contar a mesma noite duas vezes). */
export function noitesOcupadasNoMes(reservas: readonly ReservaDoPainel[], mes: string): number {
  const noites = new Set(reservas.filter(ehLocacao).flatMap((r) => r.noites).filter((n) => n.startsWith(mes)));
  return noites.size;
}

/** RN8: noites pedidas, qualquer que tenha sido o desfecho. Bloqueio não entra (RN9). */
export function resumirProcura(pedidos: readonly PedidoDeProcura[], hoje: DataISO): ResumoDaProcura {
  const desde = somarMeses(`${hoje.slice(0, 7)}-01`, -(MESES_DE_HISTORICO - 1));
  const porMes = new Map<string, number>();
  const porData = new Map<DataISO, number>();
  for (const pedido of pedidos) {
    for (const noite of noitesDe(pedido.checkin, pedido.checkout)) {
      if (noite < desde) continue;
      porMes.set(noite.slice(0, 7), (porMes.get(noite.slice(0, 7)) ?? 0) + 1);
      porData.set(noite, (porData.get(noite) ?? 0) + 1);
    }
  }

  const coletadaDesde = pedidos.map((p) => p.criadoEm.slice(0, 10)).sort()[0];
  return {
    ...(coletadaDesde === undefined ? {} : { coletadaDesde }),
    porMes: mesesContinuos([...porMes.keys()].sort()).map((mes) => ({ mes, noites: porMes.get(mes) ?? 0 })),
    maisPedidas: [...porData]
      .map(([data, total]) => ({ data, pedidos: total }))
      .sort((a, b) => b.pedidos - a.pedidos || a.data.localeCompare(b.data))
      .slice(0, DATAS_MAIS_PEDIDAS),
  };
}

/** Do primeiro ao último mês com procura, incluindo os vazios: um buraco no gráfico também informa. */
function mesesContinuos(ordenados: string[]): string[] {
  const primeiro = ordenados[0];
  const ultimo = ordenados.at(-1);
  if (primeiro === undefined || ultimo === undefined) return [];
  const meses: string[] = [];
  for (let data = `${primeiro}-01`; data.slice(0, 7) <= ultimo; data = somarMeses(data, 1)) meses.push(data.slice(0, 7));
  return meses;
}

/**
 * RN5 e RN6: meses do ano (1–12) com procura ao menos 1,5x a média. Vazio até haver 12 meses
 * de coleta, porque antes disso "o mês mais pedido" é só o que veio primeiro.
 */
export function mesesMovimentados(pedidos: readonly PedidoDeProcura[], hoje: DataISO): number[] {
  const desde = pedidos.map((p) => p.criadoEm.slice(0, 10)).sort()[0];
  if (desde === undefined || somarMeses(desde, MESES_PARA_USAR_HISTORICO) > hoje) return [];

  const noitesPorMes = new Array<number>(12).fill(0);
  for (const pedido of pedidos) {
    for (const noite of noitesDe(pedido.checkin, pedido.checkout)) {
      const indice = Number(noite.slice(5, 7)) - 1;
      noitesPorMes[indice] = (noitesPorMes[indice] ?? 0) + 1;
    }
  }
  const media = noitesPorMes.reduce((a, b) => a + b, 0) / 12;
  return noitesPorMes.flatMap((noites, i) => (media > 0 && noites >= FATOR_DE_MES_MOVIMENTADO * media ? [i + 1] : []));
}

const NOMES_DOS_MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export interface Periodo {
  nome: string;
  inicio: DataISO;
  fim: DataISO;
}

/**
 * RN7: temporadas, feriados e meses movimentados que começam em até 60 dias e ainda não
 * terminaram. Várias casas com o mesmo feriado viram um aviso só.
 */
export function periodosProximos(
  configurados: readonly Pick<PeriodoPreco, "nome" | "inicio" | "fim">[],
  meses: readonly number[],
  hoje: DataISO,
): Periodo[] {
  const dosHistoricos = meses.map((mes) => {
    const anoAtual = Number(hoje.slice(0, 4));
    const ano = mes >= Number(hoje.slice(5, 7)) ? anoAtual : anoAtual + 1;
    const inicio = `${String(ano)}-${String(mes).padStart(2, "0")}-01`;
    return { nome: `${NOMES_DOS_MESES[mes - 1] ?? ""} (muita procura)`, inicio, fim: somarDias(somarMeses(inicio, 1), -1) };
  });
  const unicos = new Map<string, Periodo>();
  for (const { nome, inicio, fim } of [...configurados, ...dosHistoricos]) {
    if (fim < hoje || diferencaEmDias(hoje, inicio) > DIAS_DE_ANTECEDENCIA_DO_AVISO) continue;
    unicos.set(`${nome}|${inicio}|${fim}`, { nome, inicio, fim });
  }
  return [...unicos.values()].sort((a, b) => a.inicio.localeCompare(b.inicio));
}

/** Noites do período, a partir de hoje, que ninguém ocupa nem segura. */
export function noitesLivresNoPeriodo(periodo: Periodo, ocupadas: ReadonlySet<DataISO>, hoje: DataISO): number {
  const inicio = periodo.inicio > hoje ? periodo.inicio : hoje;
  return noitesDePeriodoInclusivo(inicio, periodo.fim).filter((noite) => !ocupadas.has(noite)).length;
}
