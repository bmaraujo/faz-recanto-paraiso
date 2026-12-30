/**
 * Entrada de `PUT /api/admin/config` (UC-A13). O mesmo schema valida no servidor e na tela, com as
 * mensagens já escritas para o admin.
 */
import { z } from "zod";

import { normalizarEmail, normalizarTelefone } from "../dominio/contato";

export const NOME_DA_FAZENDA_MAXIMO = 80;
export const TEXTO_LEGAL_MAXIMO = 20_000;
export const FAIXAS_MAXIMAS = 8;

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;

const whatsapp = z.string().transform((valor, contexto) => {
  const normalizado = normalizarTelefone(valor);
  if (normalizado === undefined) {
    contexto.addIssue({ code: "custom", message: "Informe o número com DDD, ex.: (11) 99999-9999." });
    return z.NEVER;
  }
  return normalizado;
});

/** Vazio é permitido: o campo ainda não é usado, ou o site não mostra e-mail. */
const email = z
  .string()
  .transform(normalizarEmail)
  .pipe(z.string().max(254).refine((v) => v === "" || EMAIL.test(v), { message: "E-mail inválido." }));

const inteiro = (min: number, max: number, mensagem: string) =>
  z.number({ error: mensagem }).int(mensagem).min(min, mensagem).max(max, mensagem);

const horario = z.string().regex(HORARIO, "Use o formato 14:00.");
const texto = z.string().max(TEXTO_LEGAL_MAXIMO, "Texto longo demais.");

const faixas = z
  .array(
    z.object({
      diasMinimos: inteiro(0, 365, "Use um número de dias entre 0 e 365."),
      percentualDevolucao: inteiro(0, 100, "O percentual vai de 0 a 100."),
    }),
  )
  .max(FAIXAS_MAXIMAS, "Há faixas demais.")
  .superRefine((lista, contexto) => {
    // Lista vazia vale: a política ainda não foi definida.
    if (lista.length === 0) return;
    if (lista.some((faixa, i) => i > 0 && faixa.diasMinimos >= (lista[i - 1]?.diasMinimos ?? 0))) {
      contexto.addIssue({ code: "custom", message: "Ordene as faixas do prazo maior para o menor, sem repetir." });
    } else if (lista.at(-1)?.diasMinimos !== 0) {
      contexto.addIssue({ code: "custom", message: "A última faixa precisa cobrir 0 dias." });
    }
  });

export const configGeralSchema = z.object({
  nomeFazenda: z.string().trim().max(NOME_DA_FAZENDA_MAXIMO),
  whatsapp,
  emailContato: email,
  emailAdmin: email,
  emailRemetente: email,
  emailResponder: email,
  prazoSolicitacaoHoras: inteiro(1, 720, "O prazo deve ser entre 1 hora e 30 dias (720 horas)."),
  antecedenciaMinimaDias: inteiro(0, 90, "Use um número entre 0 e 90 dias."),
  janelaReservaMeses: inteiro(1, 24, "Use um número entre 1 e 24 meses."),
  maxSolicitacoesPendentesPorEmail: inteiro(1, 20, "Use um número entre 1 e 20."),
  horarioCheckin: horario,
  horarioCheckout: horario,
  faixasCancelamento: faixas,
  devolveTaxaLimpeza: z.boolean(),
  textoCancelamento: texto,
  textoPrivacidade: texto,
  textoTermos: texto,
  versao: z.number().int().min(0),
});

export type ConfigGeralEntrada = z.input<typeof configGeralSchema>;
export type ConfigGeralEditavel = Omit<z.output<typeof configGeralSchema>, "versao">;

export interface AvisoDeConfig {
  campo: keyof ConfigGeralEditavel;
  mensagem: string;
}

/** O que não impede salvar, mas o admin precisa saber (E7, E11). */
export function avisosDaConfig(config: ConfigGeralEditavel): AvisoDeConfig[] {
  const avisos: AvisoDeConfig[] = [];
  if (config.horarioCheckout > config.horarioCheckin) {
    avisos.push({
      campo: "horarioCheckout",
      mensagem: "O check-out está depois do check-in. Isso impede troca de hóspede no mesmo dia.",
    });
  }
  const textos = [
    ["textoPrivacidade", "privacidade"],
    ["textoTermos", "termos"],
    ["textoCancelamento", "cancelamento"],
  ] as const;
  for (const [campo, pagina] of textos) {
    if (config[campo].trim() === "") avisos.push({ campo, mensagem: `A página de ${pagina} ficará sem texto.` });
  }
  return avisos;
}
