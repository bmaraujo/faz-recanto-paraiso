/**
 * Entradas de `POST` e `PUT /api/admin/reservas` (UC-A11). Só forma: disponibilidade,
 * capacidade e contato obrigatório são do handler, que responde `409`/`422` com a mensagem.
 */
import { z } from "zod";

import { normalizarEmail, normalizarTelefone, NOME_TAMANHO_MAXIMO, NOME_TAMANHO_MINIMO } from "../dominio/contato";
import { LIMITE_VALOR_CENTAVOS } from "../dominio/precos";
import { CANAIS_DE_VENDA } from "../dominio/reservaManual";

import { dataISOSchema, ulidSchema } from "./comum";
import { EMAIL_TAMANHO_MAXIMO } from "./solicitacao";

export const OBSERVACAO_INTERNA_TAMANHO_MAXIMO = 500;
/** Várias casas num fim de ano combinado cabem folgadamente; acima disso é erro de digitação. */
const VALOR_COMBINADO_MAXIMO_CENTAVOS = LIMITE_VALOR_CENTAVOS * 10;

/** Ao contrário do formulário público, um nome só basta: é o admin anotando quem fechou. */
const nomeSchema = z
  .string()
  .transform((valor) => valor.trim().replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(NOME_TAMANHO_MINIMO, "Informe o nome do hóspede.")
      .max(NOME_TAMANHO_MAXIMO)
      .refine((valor) => !valor.includes("<"), { message: "Não use HTML." }),
  );

/** Vazio é permitido (RN5 exige um dos dois, e quem confere é o handler). */
const telefoneSchema = z.string().max(30).transform((valor, contexto) => {
  if (valor.trim() === "") return "";
  const telefone = normalizarTelefone(valor);
  if (telefone === undefined) {
    contexto.addIssue({ code: "custom", message: "Telefone inválido. Informe o DDD e o número." });
    return z.NEVER;
  }
  return telefone;
});

const emailSchema = z
  .string()
  .max(EMAIL_TAMANHO_MAXIMO)
  .transform(normalizarEmail)
  .pipe(z.union([z.literal(""), z.email({ message: "E-mail inválido." })]));

export const reservaManualSchema = z.object({
  casaId: ulidSchema,
  checkin: dataISOSchema,
  checkout: dataISOSchema,
  hospedes: z.number().int().min(1).max(100),
  hospede: z.object({ nome: nomeSchema, telefone: telefoneSchema.default(""), email: emailSchema.default("") }),
  canal: z.enum(CANAIS_DE_VENDA),
  /** Ausente = vale a tabela. */
  totalCentavosCombinado: z.number().int().min(0).max(VALOR_COMBINADO_MAXIMO_CENTAVOS).optional(),
  observacaoInterna: z
    .string()
    .trim()
    .max(OBSERVACAO_INTERNA_TAMANHO_MAXIMO)
    .refine((valor) => !valor.includes("<"), { message: "Não use HTML." })
    .optional(),
});

/** A edição envia o formulário inteiro e a versão que a tela leu (evita gravar por cima). */
export const edicaoDeReservaSchema = reservaManualSchema.extend({ versao: z.number().int().min(0) });

export type ReservaManualEntrada = z.input<typeof reservaManualSchema>;
export type ReservaManual = z.output<typeof reservaManualSchema>;
