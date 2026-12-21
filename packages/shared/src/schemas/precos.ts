/**
 * Validação de forma da configuração de preços de uma casa (UC-A04).
 *
 * Mirror do tipo `ConfigPrecos` de `dominio/precos.ts` — os dois devem evoluir
 * juntos. Este schema checa **tipo e sinal** (é um inteiro? é ≥ 0?); os limiares de
 * negócio (diária base > 0, mínimo entre 1 e `maxNoites`, sobreposição de períodos...)
 * continuam exclusivamente em `validarConfigPrecos`, que já tem os testes dos 17
 * casos de docs/01-negocio/02-regras-de-preco.md. Duplicar o limiar aqui só criaria
 * uma segunda definição de "válido" para divergir da primeira.
 */

import { z } from "zod";

import { DIAS_DA_SEMANA } from "../dominio/datas";
import type { ConfigPrecos, PeriodoPreco } from "../dominio/precos";
import { dataISOSchema } from "./comum";

/** Centavos: inteiro, nunca negativo. Dinheiro em `float` não é aceito na fronteira. */
const centavosSchema = z.number().int().nonnegative();

/**
 * Contagens (noites, hóspedes): inteiro não negativo. **Zero passa de propósito** —
 * "pelo menos 1" é regra de negócio de `validarConfigPrecos`, que responde `422` com
 * a mensagem do UC-A04 (E3, E4); um `.positive()` aqui viraria um `400` genérico, sem
 * dizer ao admin o que corrigir. Mesma separação de `diariaBaseCentavos`.
 */
const contagemSchema = z.number().int().nonnegative();

export const diaDaSemanaSchema = z.enum(DIAS_DA_SEMANA);

export const periodoPrecoSchema: z.ZodType<PeriodoPreco> = z.object({
  id: z.string().min(1).max(100),
  nome: z.string().min(1).max(120),
  inicio: dataISOSchema,
  fim: dataISOSchema,
  diariaCentavos: centavosSchema,
  minNoites: contagemSchema,
});

export const configPrecosSchema: z.ZodType<ConfigPrecos> = z.object({
  diariaBaseCentavos: centavosSchema,
  diariaFimDeSemanaCentavos: centavosSchema,
  diasFimDeSemana: z.array(diaDaSemanaSchema),
  temporadas: z.array(periodoPrecoSchema),
  feriados: z.array(periodoPrecoSchema),
  minNoitesPadrao: contagemSchema,
  maxNoites: contagemSchema,
  taxaLimpezaCentavos: centavosSchema,
  hospedesInclusos: contagemSchema,
  capacidadeMaxima: contagemSchema,
  valorHospedeExtraPorNoiteCentavos: centavosSchema,
});

/**
 * Corpo de `PUT /api/admin/casas/{casaId}/precos` (UC-A04): a configuração mais
 * `versao` para controle otimista. Só forma — as regras (diária base > 0, período
 * invertido, teto de sanidade...) são de `validarConfigPrecos`, para o erro sair com
 * código e mensagem próprios (`422 CONFIGURACAO_INVALIDA`) e não como `400` genérico.
 */
export const precosEdicaoSchema = configPrecosSchema.and(
  z.object({ versao: z.number().int().nonnegative() }),
);

export type PrecosEdicao = z.infer<typeof precosEdicaoSchema>;

/**
 * Corpo de `POST /api/admin/casas/{casaId}/precos/validar` (UC-A04): a configuração
 * ainda **não salva** e, opcionalmente, uma estadia para simular com ela — é o que
 * alimenta o simulador embutido da tela.
 */
export const validarPrecosSchema = configPrecosSchema.and(
  z.object({
    simulacao: z
      .object({
        checkin: dataISOSchema,
        checkout: dataISOSchema,
        hospedes: z.number().int().positive(),
      })
      .optional(),
  }),
);

export type ValidarPrecos = z.infer<typeof validarPrecosSchema>;
