/** O que `GET /api/admin/painel` devolve (UC-A18). Só tipos: as regras ficam no backend. */
import type { DataISO } from "./datas";

export type SituacaoHoje = "ALUGADA" | "BLOQUEADA" | "AGUARDANDO" | "LIVRE";

export interface PeriodoMovimentado {
  nome: string;
  inicio: DataISO;
  fim: DataISO;
  casas: { casaId: string; casaNome: string; noitesLivres: number }[];
}

export interface PedidoPendente {
  reservaId: string;
  casaNome: string;
  checkin: DataISO;
  checkout: DataISO;
  hospedeNome: string;
  telefone: string;
  totalCentavos: number;
  expiraEm?: string;
  expirada: boolean;
}

export interface FilaParaAvisar {
  esperaId: string;
  casaNome: string;
  checkin: DataISO;
  checkout: DataISO;
  hospedeNome: string;
  telefone: string;
}

export interface Pendencias {
  pedidos: PedidoPendente[];
  filaParaAvisar: FilaParaAvisar[];
  casasIncompletas: { casaId: string; casaNome: string; faltando: string[] }[];
}

export interface LocacaoResumida {
  reservaId: string;
  casaNome: string;
  checkin: DataISO;
  checkout: DataISO;
  noites: number;
  hospedeNome: string;
  totalCentavos: number;
}

export interface CasaHoje {
  casaId: string;
  casaNome: string;
  situacao: SituacaoHoje;
  /** Dia em que a situação de hoje termina (check-out ou último dia do bloqueio). */
  ate?: DataISO;
  motivo?: string;
  proxima?: LocacaoResumida;
  pedidosAConfirmar: number;
  naFila: number;
}

export interface MesAtual {
  /** `AAAA-MM`. */
  mes: string;
  casas: { casaId: string; casaNome: string; noitesOcupadas: number; noitesDoMes: number }[];
  totalCombinadoCentavos: number;
}

export interface ResumoDaProcura {
  /** Data da primeira procura registrada; ausente enquanto não há nenhuma. */
  coletadaDesde?: DataISO;
  porMes: { mes: string; noites: number }[];
  maisPedidas: { data: DataISO; pedidos: number }[];
}

/** Cada bloco é montado sozinho: um que falha não derruba os outros. */
export type Bloco<T> = { dados: T; erro?: undefined } | { dados: null; erro: string };

export interface ProcuraPorCasa {
  geral: ResumoDaProcura;
  porCasa: Record<string, ResumoDaProcura>;
}

export interface Painel {
  hoje: DataISO;
  casas: { casaId: string; casaNome: string }[];
  periodos: Bloco<PeriodoMovimentado[]>;
  pendencias: Bloco<Pendencias>;
  casasHoje: Bloco<CasaHoje[]>;
  proximas: Bloco<LocacaoResumida[]>;
  mesAtual: Bloco<MesAtual>;
  procura: Bloco<ProcuraPorCasa>;
}
