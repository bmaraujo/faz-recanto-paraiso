/**
 * Entradas do backoffice para reservas e fila (UC-A06..A09, UC-A17).
 *
 * Só forma: a regra (transição permitida, prazo máximo, desconto) é do servidor.
 * Texto livre sem `<`, que é como o HTML começa; o e-mail e o telefone do hóspede
 * nunca entram em um motivo.
 */
import { z } from "zod";

import { dataISOSchema, ulidSchema } from "./comum";

export const MOTIVO_TAMANHO_MINIMO = 3;
export const MOTIVO_TAMANHO_MAXIMO = 500;
/** Estender o prazo: no máximo 30 dias a partir de agora (UC-A09, RN5). */
export const MAX_HORAS_ESTENDER_PRAZO = 720;

const textoSimples = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo)
    .refine((valor) => !valor.includes("<"), { message: "Não use HTML." });

const motivoObrigatorio = textoSimples(MOTIVO_TAMANHO_MAXIMO).pipe(z.string().min(MOTIVO_TAMANHO_MINIMO, "Informe o motivo."));

export const confirmarReservaSchema = z.object({
  descontoCentavos: z.number().int().min(0).max(100_000_000).default(0),
  observacaoInterna: textoSimples(MOTIVO_TAMANHO_MAXIMO).optional(),
});

export const recusarReservaSchema = z.object({ motivo: motivoObrigatorio });

export const cancelarReservaAdminSchema = z.object({
  motivo: motivoObrigatorio,
  solicitadoPeloHospede: z.boolean().default(false),
});

export const estenderPrazoSchema = z.object({
  horasAdicionais: z.number().int().min(1).max(MAX_HORAS_ESTENDER_PRAZO),
});

export const STATUS_DE_RESERVA = ["SOLICITADA", "CONFIRMADA", "RECUSADA", "EXPIRADA", "CANCELADA", "CONCLUIDA"] as const;

/** `status` chega separado por vírgula (`?status=SOLICITADA,CONFIRMADA`). */
export const consultaReservasSchema = z.object({
  de: dataISOSchema.optional(),
  ate: dataISOSchema.optional(),
  casaId: ulidSchema.optional(),
  q: z.string().trim().max(100).optional(),
  status: z
    .string()
    .optional()
    .transform((valor) => (valor === undefined || valor === "" ? [] : valor.split(",")))
    .pipe(z.array(z.enum(STATUS_DE_RESERVA))),
});

export const consultaFilaAdminSchema = z.object({ casaId: ulidSchema.optional() });
