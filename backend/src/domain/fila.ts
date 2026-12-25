/**
 * Fila de espera (UC-P09, UC-A17, ADR-014). Quem entra não segura noite nenhuma: só deixa
 * registrado que quer as datas caso a pré-reserva à frente caia.
 */
import type { DataISO } from "@recanto/shared";

import { HORAS_ANTES_DO_CHECKIN, instanteDoCheckin, type Hospede } from "./reservas";

export const ESTADOS_FILA = ["AGUARDANDO", "PROMOVIDA", "ENCERRADA", "EXPIRADA", "CANCELADA"] as const;
export type StatusFila = (typeof ESTADOS_FILA)[number];

/** Limites assumidos no ADR-014 (a confirmar com o proprietário). */
export const MAX_ENTRADAS_POR_EMAIL = 3;
export const MAX_ENTRADAS_POR_CASA = 10;

export interface EntradaDaFila {
  esperaId: string;
  casaId: string;
  casaNome: string;
  status: StatusFila;
  checkin: DataISO;
  checkout: DataISO;
  noites: DataISO[];
  hospedes: number;
  hospede: Hospede;
  tokenAcessoHash: string;
  /** Preenchido quando promovida: a reserva que ela virou. */
  reservaId?: string;
  /**
   * Quando o admin confirmou a reserva dessas datas. Sem e-mail, a entrada NÃO é encerrada na hora:
   * fica "para avisar" até o admin dizer que avisou a pessoa (ADR-014, V1). Enquanto isso não é promovida.
   */
  datasConfirmadasEm?: string;
  /** A entrada deixa de valer 12 h antes do check-in: depois disso não dá mais tempo de agir. */
  expiraEm: string;
  criadoEm: string;
  atualizadoEm: string;
}

/** Quando a entrada perde a validade, ou `undefined` se o teto já passou (não vale entrar). */
export function calcularValidadeDaEntrada(agora: Date, checkin: DataISO, horarioCheckin: string): Date | undefined {
  const teto = new Date(instanteDoCheckin(checkin, horarioCheckin).getTime() - HORAS_ANTES_DO_CHECKIN * 3_600_000);
  return teto.getTime() > agora.getTime() ? teto : undefined;
}

export type SituacaoDasNoites = "TUDO_LIVRE" | "PODE_ENTRAR_NA_FILA" | "TEM_NOITE_OCUPADA";

/**
 * Decide o que a tentativa de entrar na fila significa (UC-P09, RN1–RN3): só vale quando há
 * ao menos uma noite reservada e nenhuma ocupada. Tudo livre → reservar direto.
 */
export function situacaoDasNoites(noites: { livres: DataISO[]; reservadas: DataISO[]; ocupadas: DataISO[] }): SituacaoDasNoites {
  if (noites.ocupadas.length > 0) return "TEM_NOITE_OCUPADA";
  return noites.reservadas.length > 0 ? "PODE_ENTRAR_NA_FILA" : "TUDO_LIVRE";
}

/** Dois períodos `[checkin, checkout)` se sobrepõem se um começa antes do outro terminar. */
export function periodosSeSobrepoem(a: { checkin: DataISO; checkout: DataISO }, b: { checkin: DataISO; checkout: DataISO }): boolean {
  return a.checkin < b.checkout && b.checkin < a.checkout;
}
