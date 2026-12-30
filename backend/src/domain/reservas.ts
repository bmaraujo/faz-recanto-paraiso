/**
 * Regras da reserva (UC-P04, UC-P06, UC-A07..A09): estados, transições permitidas e o
 * prazo da pré-reserva. Funções puras sobre dados já lidos — não tocam o banco.
 *
 * A máquina de estados é a de docs/01-negocio/03-ciclo-de-vida-da-reserva.md. Ela é
 * validada AQUI e de novo no banco, com escrita condicional ao estado esperado: nunca só
 * na interface.
 */
import type { CanalDeVenda, Cotacao, DataISO } from "@recanto/shared";

export const ESTADOS_RESERVA = [
  "SOLICITADA",
  "CONFIRMADA",
  "RECUSADA",
  "EXPIRADA",
  "CANCELADA",
  "CONCLUIDA",
] as const;
export type StatusReserva = (typeof ESTADOS_RESERVA)[number];

/** `WHATSAPP`: criada pelo clique no WhatsApp; `FILA`: promovida da fila (ADR-014). */
export const ORIGENS_RESERVA = ["SITE", "WHATSAPP", "FILA", "MANUAL"] as const;
export type OrigemReserva = (typeof ORIGENS_RESERVA)[number];

/**
 * De onde cada estado pode ir. `SOLICITADA → SOLICITADA` é "estender prazo" (UC-A09).
 * Qualquer outra transição é proibida e vira `409 TRANSICAO_INVALIDA`.
 */
const TRANSICOES: Readonly<Record<StatusReserva, readonly StatusReserva[]>> = {
  SOLICITADA: ["SOLICITADA", "CONFIRMADA", "RECUSADA", "EXPIRADA", "CANCELADA"],
  CONFIRMADA: ["CANCELADA", "CONCLUIDA"],
  RECUSADA: [],
  EXPIRADA: [],
  CANCELADA: [],
  CONCLUIDA: [],
};

export function transicaoPermitida(de: StatusReserva, para: StatusReserva): boolean {
  return TRANSICOES[de].includes(para);
}

/** Todos os estados dos quais `para` é alcançável: o que a escrita condicional confere. */
export function origensPermitidas(para: StatusReserva): StatusReserva[] {
  return ESTADOS_RESERVA.filter((de) => transicaoPermitida(de, para));
}

/** `RECUSADA`, `EXPIRADA`, `CANCELADA` e `CONCLUIDA`: de um estado final não se volta. */
export function ehEstadoFinal(status: StatusReserva): boolean {
  return TRANSICOES[status].length === 0;
}

export interface Hospede {
  nome: string;
  email: string;
  telefone: string;
}

export interface EntradaDoHistorico {
  de: StatusReserva | null;
  para: StatusReserva;
  em: string;
  /** `HOSPEDE`, `SISTEMA` ou o `sub` do admin. */
  por: string;
  motivo?: string;
}

/** O item `RESERVA#<id>/META` como o domínio o enxerga. */
export interface Reserva {
  reservaId: string;
  casaId: string;
  casaNome: string;
  status: StatusReserva;
  origem: OrigemReserva;
  checkin: DataISO;
  checkout: DataISO;
  noites: DataISO[];
  hospedes: number;
  hospede: Hospede;
  observacaoHospede?: string;
  /** A cotação recalculada no servidor no momento do pedido. */
  valores: Cotacao;
  pagamento: { situacao: "NAO_REGISTRADO" };
  /** SHA-256 do token de acesso: o token em si nunca é guardado (volta uma única vez). */
  tokenAcessoHash: string;
  /** Só enquanto `SOLICITADA`. */
  expiraEm?: string;
  historico: EntradaDoHistorico[];
  emailsEnviados: string[];
  confirmadaEm?: string;
  canceladaEm?: string;
  canceladoPor?: string;
  motivoInterno?: string;
  /** Só em reservas lançadas ou editadas pelo admin (UC-A11). */
  canal?: CanalDeVenda;
  /** O preço de tabela na época, para comparar com o combinado. */
  cotacaoTabela?: Cotacao;
  /** Incrementa a cada edição: evita gravar por cima de outra alteração. */
  versao?: number;
  criadoEm: string;
  atualizadoEm: string;
}

// ---------------------------------------------------------------------------
// Prazo da pré-reserva (UC-P04, passo 7.6; ADR-010)
// ---------------------------------------------------------------------------

/** O teto: a pré-reserva nunca passa de 12 h antes do horário de check-in. */
export const HORAS_ANTES_DO_CHECKIN = 12;

/** O Brasil não tem horário de verão desde 2019; todo horário do negócio é `America/Sao_Paulo`. */
const DESLOCAMENTO_SAO_PAULO = "-03:00";
const HORARIO_PADRAO = "14:00";
const MS_POR_HORA = 3_600_000;

/** O instante do check-in: a data da estadia com o horário de entrada da fazenda. */
export function instanteDoCheckin(checkin: DataISO, horarioCheckin: string): Date {
  const horario = /^\d{2}:\d{2}$/.test(horarioCheckin) ? horarioCheckin : HORARIO_PADRAO;
  return new Date(`${checkin}T${horario}:00${DESLOCAMENTO_SAO_PAULO}`);
}

/**
 * `expiraEm` = o menor entre "agora + prazo configurado" e "12 h antes do check-in" (A2).
 * `undefined` quando esse teto já passou: não há prazo possível, e a tela explica.
 */
export function calcularExpiraEm(entrada: {
  agora: Date;
  prazoHoras: number;
  checkin: DataISO;
  horarioCheckin: string;
}): Date | undefined {
  const { agora, prazoHoras, checkin, horarioCheckin } = entrada;
  const porPrazo = agora.getTime() + prazoHoras * MS_POR_HORA;
  const teto = instanteDoCheckin(checkin, horarioCheckin).getTime() - HORAS_ANTES_DO_CHECKIN * MS_POR_HORA;
  const expiraEm = Math.min(porPrazo, teto);
  return expiraEm > agora.getTime() ? new Date(expiraEm) : undefined;
}

// ---------------------------------------------------------------------------
// Antiabuso (UC-P04, E4) e prazos de retenção
// ---------------------------------------------------------------------------

/** Quanto tempo um item que saiu de cena fica no banco antes do TTL apagar (LGPD, 90 dias). */
export const DIAS_DE_RETENCAO = 90;
const MS_POR_DIA = 24 * MS_POR_HORA;

/** `ttl` do DynamoDB: segundos desde a época, `dias` depois de `base`. */
export function ttlEmSegundos(base: Date, dias: number): number {
  return Math.floor((base.getTime() + dias * MS_POR_DIA) / 1000);
}

/** O prazo visível ao hóspede ("até 13/10 às 15h30"): o instante, em ISO com o fuso do negócio. */
export function vencida(expiraEm: string | undefined, agora: Date): boolean {
  return expiraEm !== undefined && new Date(expiraEm).getTime() <= agora.getTime();
}
