/**
 * Entradas públicas que seguram ou disputam datas: `POST /api/solicitacoes` (UC-P04, e o
 * clique no WhatsApp do UC-P07) e `POST /api/fila` (UC-P09).
 *
 * Só **forma** e a normalização dos contatos. Antecedência, capacidade e disponibilidade
 * são regra de negócio e ficam em `dominio/` e no handler, para responderem `422`/`409`
 * com a mensagem do UC em vez de um `400` genérico.
 */
import { z } from "zod";

import { normalizarEmail, normalizarNome, normalizarTelefone } from "../dominio/contato";

import { dataISOSchema, ulidSchema } from "./comum";

export const OBSERVACAO_TAMANHO_MAXIMO = 1000;
export const EMAIL_TAMANHO_MAXIMO = 150;
/** Milissegundos mínimos entre abrir e enviar o formulário (antirrobô, UC-P04). */
export const TEMPO_MINIMO_FORMULARIO_MS = 3000;

const nomeSchema = z
  .string()
  .transform((valor, contexto) => {
    const nome = normalizarNome(valor);
    if (nome === undefined) {
      contexto.addIssue({ code: "custom", message: "Informe nome e sobrenome." });
      return z.NEVER;
    }
    return nome;
  });

const emailSchema = z
  .string()
  .max(EMAIL_TAMANHO_MAXIMO)
  .transform(normalizarEmail)
  .pipe(z.email({ message: "E-mail inválido." }));

const telefoneSchema = z.string().transform((valor, contexto) => {
  const telefone = normalizarTelefone(valor);
  if (telefone === undefined) {
    contexto.addIssue({ code: "custom", message: "Telefone inválido. Informe o DDD e o número." });
    return z.NEVER;
  }
  return telefone;
});

/** Observação em texto puro: sem `<`, que é como o HTML começa. */
const observacaoSchema = z
  .string()
  .trim()
  .max(OBSERVACAO_TAMANHO_MAXIMO)
  .refine((valor) => !valor.includes("<"), { message: "A observação não pode ter HTML." });

const campos = {
  casaId: ulidSchema,
  checkin: dataISOSchema,
  checkout: dataISOSchema,
  hospedes: z.number().int().min(1).max(100),
  nome: nomeSchema,
  email: emailSchema,
  telefone: telefoneSchema,
  /** Honeypot: um robô preenche, uma pessoa nem vê. Deve vir vazio. */
  _hp: z.string().max(200).optional(),
  /** Tempo, em ms, entre carregar e enviar o formulário. */
  _t: z.number().int().min(0).optional(),
};

export const CANAIS_DE_SOLICITACAO = ["SITE", "WHATSAPP"] as const;
export type CanalDeSolicitacao = (typeof CANAIS_DE_SOLICITACAO)[number];

export const solicitacaoEntradaSchema = z.object({
  ...campos,
  canal: z.enum(CANAIS_DE_SOLICITACAO).default("SITE"),
  observacao: observacaoSchema.optional(),
  /** Aceite das regras e da privacidade (no WhatsApp, o da privacidade). Tem de ser `true`. */
  aceiteTermos: z.literal(true, { message: "É preciso aceitar para continuar." }),
});

export type SolicitacaoEntrada = z.infer<typeof solicitacaoEntradaSchema>;

export const filaEntradaSchema = z.object({
  ...campos,
  /** Leu "isto não é uma reserva" (UC-P09, RN9). */
  aceiteAviso: z.literal(true, { message: "Leia o aviso para entrar na fila." }),
  aceitePrivacidade: z.literal(true, { message: "É preciso aceitar a privacidade." }),
});

export type FilaEntrada = z.infer<typeof filaEntradaSchema>;

/** `?t=` de `/reserva/<id>` e `/fila/<id>`: 32 bytes em base64url = 43 caracteres. */
export const tokenDeAcessoSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
