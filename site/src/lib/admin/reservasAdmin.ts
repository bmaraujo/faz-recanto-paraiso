/**
 * Regras das telas de reservas e fila do backoffice (UC-A06..A09, UC-A17), sem interface.
 */
import { codigoDaReserva, montarUrlWhatsApp } from "@recanto/shared/whatsapp";

import type { EntradaDaFilaDoAdmin, ReservaDoAdmin, StatusDeReserva } from "./apiAdmin";
import { reaisParaCentavos } from "./formularioPrecos";

export type AbaDeReservas = "pendentes" | "confirmadas" | "encerradas";

export const STATUS_DA_ABA: Record<AbaDeReservas, StatusDeReserva[]> = {
  pendentes: ["SOLICITADA"],
  confirmadas: ["CONFIRMADA"],
  encerradas: ["RECUSADA", "EXPIRADA", "CANCELADA", "CONCLUIDA"],
};

export const ROTULO_DA_ABA: Record<AbaDeReservas, string> = {
  pendentes: "Pendentes",
  confirmadas: "Confirmadas",
  encerradas: "Encerradas",
};

export const ROTULO_DO_STATUS: Record<StatusDeReserva, string> = {
  SOLICITADA: "Aguardando confirmação",
  CONFIRMADA: "Confirmada",
  RECUSADA: "Recusada",
  EXPIRADA: "Expirada",
  CANCELADA: "Cancelada",
  CONCLUIDA: "Concluída",
};

export const ROTULO_DA_ORIGEM: Record<ReservaDoAdmin["origem"], string> = {
  SITE: "Pelo site",
  WHATSAPP: "Pelo WhatsApp",
  FILA: "Veio da fila",
  MANUAL: "Manual",
};

export function reservaEstaNaAba(reserva: ReservaDoAdmin, aba: AbaDeReservas): boolean {
  return STATUS_DA_ABA[aba].includes(reserva.status);
}

/** Dois períodos `[checkin, checkout)` se sobrepõem se um começa antes do outro terminar. */
function sobrepoe(a: { checkin: string; checkout: string }, b: { checkin: string; checkout: string }): boolean {
  return a.checkin < b.checkout && b.checkin < a.checkout;
}

/** Quem espera pelas datas desta reserva (mesma casa, período que se cruza), por ordem de chegada. */
export function filaDaReserva(reserva: ReservaDoAdmin, fila: EntradaDaFilaDoAdmin[]): EntradaDaFilaDoAdmin[] {
  return fila
    .filter((e) => e.status === "AGUARDANDO" && e.casaId === reserva.casaId && sobrepoe(e, reserva))
    .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
}

export type ResultadoDoDesconto = { ok: true; centavos: number } | { ok: false; mensagem: string };

/** Campo vazio = sem desconto; texto que não é dinheiro é recusado, nunca adivinhado. */
export function analisarDesconto(texto: string): ResultadoDoDesconto {
  if (texto.trim() === "") return { ok: true, centavos: 0 };
  const centavos = reaisParaCentavos(texto);
  if (centavos === undefined) return { ok: false, mensagem: "Informe um valor em reais, por exemplo 200 ou 150,50." };
  return { ok: true, centavos };
}

const MOTIVO_MINIMO = 3;

/** O servidor exige de 3 a 500 caracteres, sem HTML; a tela confere antes de ir. */
export function analisarMotivo(texto: string): { ok: true; motivo: string } | { ok: false; mensagem: string } {
  const motivo = texto.trim();
  if (motivo.length < MOTIVO_MINIMO) return { ok: false, mensagem: "Informe o motivo (pelo menos 3 letras)." };
  if (motivo.length > 500) return { ok: false, mensagem: "O motivo pode ter no máximo 500 caracteres." };
  if (motivo.includes("<")) return { ok: false, mensagem: "Não use o sinal < no motivo." };
  return { ok: true, motivo };
}

const MS_POR_HORA = 3_600_000;

/** "vence em 5 h", "vence em 2 dias", "vencida". Para decidir rápido, não para contar o segundo. */
export function prazoRestante(expiraEm: string | undefined, agora: Date): string | undefined {
  if (expiraEm === undefined) return undefined;
  const horas = (new Date(expiraEm).getTime() - agora.getTime()) / MS_POR_HORA;
  if (horas <= 0) return "vencida";
  if (horas < 1) return "vence em menos de 1 h";
  if (horas < 48) return `vence em ${String(Math.floor(horas))} h`;
  return `vence em ${String(Math.floor(horas / 24))} dias`;
}

/** Link para o admin falar com o hóspede pelo WhatsApp, com o código da reserva na mensagem. */
export function linkParaFalarComOHospede(reserva: ReservaDoAdmin): string | undefined {
  const primeiroNome = reserva.hospede.nome.split(" ")[0] ?? "";
  return montarUrlWhatsApp(
    reserva.hospede.telefone,
    `Olá, ${primeiroNome}! Sobre a reserva ${codigoDaReserva(reserva.reservaId)} na ${reserva.casaNome}.`,
  );
}

export function linkParaFalarComQuemEspera(entrada: EntradaDaFilaDoAdmin): string | undefined {
  const primeiroNome = entrada.hospede.nome.split(" ")[0] ?? "";
  return montarUrlWhatsApp(entrada.hospede.telefone, `Olá, ${primeiroNome}! Sobre a fila de espera da ${entrada.casaNome}.`);
}

/** As extensões de prazo oferecidas no atalho (UC-A09). */
export const EXTENSOES_DE_PRAZO = [
  { horas: 24, rotulo: "+24 horas" },
  { horas: 48, rotulo: "+48 horas" },
  { horas: 168, rotulo: "+7 dias" },
] as const;
