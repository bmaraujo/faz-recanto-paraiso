/**
 * Entradas de `POST /api/admin/bloqueios` e `GET /api/admin/bloqueios` (UC-A05).
 *
 * Só forma aqui. As regras de negócio — `fim >= inicio` (RN2), máximo de 60
 * noites (RN3), não sobrescrever reserva (RN4) — dependem de datas e do estado
 * do banco e vivem em `backend/src/domain/bloqueios.ts`, para o servidor
 * responder `422`/`409` com a mensagem do UC em vez de um `400` genérico.
 */
import { z } from "zod";

import { dataISOSchema, ulidSchema } from "./comum";

/**
 * RN3: 1 item do bloqueio + 60 noites = 61, dentro dos 100 de uma transação. Mora aqui para o
 * servidor e a tela do backoffice (que avisa antes de enviar) usarem o mesmo número.
 */
export const MAX_NOITES_BLOQUEIO = 60;

/** RN6: o motivo é obrigatório (3–200 caracteres) e interno. */
export const MOTIVO_BLOQUEIO_TAMANHO_MINIMO = 3;
export const MOTIVO_BLOQUEIO_TAMANHO_MAXIMO = 200;

export const criarBloqueioSchema = z.object({
  casaId: ulidSchema,
  // Inclusivos e referentes a NOITES (RN1) — diferente de check-in/check-out.
  inicio: dataISOSchema,
  fim: dataISOSchema,
  // `trim` antes do `min`: "   " não pode valer como motivo.
  motivo: z
    .string()
    .trim()
    .min(MOTIVO_BLOQUEIO_TAMANHO_MINIMO)
    .max(MOTIVO_BLOQUEIO_TAMANHO_MAXIMO),
  // A6: sem isto, noites já bloqueadas dão 409; com isto, só as livres são criadas.
  ignorarNoitesBloqueadas: z.boolean().optional(),
});

export type CriarBloqueio = z.infer<typeof criarBloqueioSchema>;

/** Todos opcionais: sem `casaId` lista todas as casas; sem datas, usa o padrão do servidor. */
export const consultaBloqueiosSchema = z.object({
  casaId: ulidSchema.optional(),
  de: dataISOSchema.optional(),
  ate: dataISOSchema.optional(),
});

export type ConsultaBloqueios = z.infer<typeof consultaBloqueiosSchema>;
