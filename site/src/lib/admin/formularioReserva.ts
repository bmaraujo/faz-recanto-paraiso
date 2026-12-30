/**
 * Formulário da reserva manual (UC-A11), sem interface. A validação de forma é o MESMO schema do
 * servidor; quem decide sobre conflito de datas é sempre o servidor.
 */
import type { ConfigPrecos } from "@recanto/shared/precos";
import { ehErroCotacao } from "@recanto/shared/precos";
import { cotacaoDeTabela, type CanalDeVenda } from "@recanto/shared/reserva-manual";
import { reservaManualSchema, type ReservaManualEntrada } from "@recanto/shared/reserva-manual-schema";

import type { ReservaDoAdmin } from "./apiAdmin";
import { centavosParaReais, reaisParaCentavos } from "./formularioPrecos";

export const ROTULO_DO_CANAL: Record<CanalDeVenda, string> = {
  WHATSAPP: "WhatsApp",
  SITE: "Site",
  INDICACAO: "Indicação",
  AIRBNB: "Airbnb",
  BOOKING: "Booking",
  OUTRO: "Outro",
};

export interface FormularioDeReserva {
  casaId: string;
  checkin: string;
  checkout: string;
  hospedes: string;
  nome: string;
  telefone: string;
  email: string;
  canal: CanalDeVenda;
  valorDiferente: boolean;
  valorCombinado: string;
  observacao: string;
}

export function formularioDeReservaVazio(casaId = ""): FormularioDeReserva {
  return {
    casaId,
    checkin: "",
    checkout: "",
    hospedes: "",
    nome: "",
    telefone: "",
    email: "",
    canal: "WHATSAPP",
    valorDiferente: false,
    valorCombinado: "",
    observacao: "",
  };
}

export function formularioDaReserva(reserva: ReservaDoAdmin): FormularioDeReserva {
  const tabela = reserva.cotacaoTabela?.totalCentavos;
  // Sem tabela guardada (pedido do site), o valor atual é o que o hóspede viu: mantém como combinado.
  const valorDiferente = tabela !== reserva.valores.totalCentavos;
  return {
    casaId: reserva.casaId,
    checkin: reserva.checkin,
    checkout: reserva.checkout,
    hospedes: String(reserva.hospedes),
    nome: reserva.hospede.nome,
    telefone: reserva.hospede.telefone,
    email: reserva.hospede.email,
    canal: reserva.canal ?? (reserva.origem === "WHATSAPP" ? "WHATSAPP" : "SITE"),
    valorDiferente,
    valorCombinado: valorDiferente ? centavosParaReais(reserva.valores.totalCentavos) : "",
    observacao: reserva.motivoInterno ?? "",
  };
}

/** O preço de tabela para o que está preenchido, ou a explicação de por que não dá para calcular. */
export function valorDeTabela(
  form: FormularioDeReserva,
  precos: ConfigPrecos | undefined,
): { totalCentavos: number; noites: number } | { aviso: string } | undefined {
  const hospedes = Number(form.hospedes);
  if (precos === undefined || form.checkin === "" || form.checkout === "" || !Number.isInteger(hospedes) || hospedes < 1) return undefined;
  const cotacao = cotacaoDeTabela(precos, { checkin: form.checkin, checkout: form.checkout, hospedes });
  return ehErroCotacao(cotacao) ? { aviso: cotacao.mensagem } : { totalCentavos: cotacao.totalCentavos, noites: cotacao.noites };
}

export type CampoDeReserva = "casaId" | "checkin" | "checkout" | "hospedes" | "nome" | "telefone" | "email" | "valorCombinado" | "observacao";

export type AnaliseDaReserva =
  | { ok: true; entrada: ReservaManualEntrada }
  | { ok: false; erros: Partial<Record<CampoDeReserva, string>> };

/** Caminho do campo no schema → campo da tela. */
const CAMPO_DA_TELA: Record<string, CampoDeReserva> = {
  casaId: "casaId",
  checkin: "checkin",
  checkout: "checkout",
  hospedes: "hospedes",
  "hospede.nome": "nome",
  "hospede.telefone": "telefone",
  "hospede.email": "email",
  observacaoInterna: "observacao",
};

const MENSAGEM_DO_CAMPO: Partial<Record<CampoDeReserva, string>> = {
  casaId: "Escolha a casa.",
  checkin: "Informe a data de entrada.",
  checkout: "Informe a data de saída.",
  hospedes: "Informe quantas pessoas.",
};

export function analisarReserva(form: FormularioDeReserva): AnaliseDaReserva {
  const erros: Partial<Record<CampoDeReserva, string>> = {};

  const combinado = form.valorDiferente ? reaisParaCentavos(form.valorCombinado) : undefined;
  if (form.valorDiferente && combinado === undefined) erros.valorCombinado = "Informe um valor em reais, por exemplo 2000 ou 1.850,50.";

  const entrada: ReservaManualEntrada = {
    casaId: form.casaId,
    checkin: form.checkin,
    checkout: form.checkout,
    hospedes: Number(form.hospedes),
    hospede: { nome: form.nome, telefone: form.telefone, email: form.email },
    canal: form.canal,
    ...(combinado === undefined ? {} : { totalCentavosCombinado: combinado }),
    observacaoInterna: form.observacao,
  };

  const validado = reservaManualSchema.safeParse(entrada);
  if (!validado.success) {
    for (const problema of validado.error.issues) {
      const campo = CAMPO_DA_TELA[problema.path.join(".")];
      if (campo !== undefined) erros[campo] ??= MENSAGEM_DO_CAMPO[campo] ?? problema.message;
    }
  }
  if (form.checkin !== "" && form.checkout !== "" && form.checkout <= form.checkin) {
    erros.checkout ??= "A saída precisa ser depois da entrada.";
  }
  if (form.telefone.trim() === "" && form.email.trim() === "") erros.telefone ??= "Informe pelo menos telefone ou e-mail.";

  return Object.keys(erros).length > 0 ? { ok: false, erros } : { ok: true, entrada };
}
