/**
 * Regras da reserva manual (UC-A11) que o navegador e o servidor aplicam igual: o valor de
 * tabela, o valor combinado por fora e a situação inicial conforme as datas.
 */
import { compararDatas, type DataISO } from "./datas";
import { MAX_NOITES_PERMITIDO, calcularCotacao, type ConfigPrecos, type Cotacao, type ResultadoCotacao } from "./precos";

/** De onde o admin diz que a locação veio (UC-A11, RN9). */
export const CANAIS_DE_VENDA = ["SITE", "WHATSAPP", "AIRBNB", "BOOKING", "INDICACAO", "OUTRO"] as const;
export type CanalDeVenda = (typeof CANAIS_DE_VENDA)[number];

/**
 * Preço de tabela para uma locação que o admin já fechou. Antecedência, janela de reserva e
 * mínimo de noites são regras para o hóspede: aqui não valem (datas passadas são aceitas).
 * Capacidade da casa e o teto de 60 noites continuam valendo.
 */
export function cotacaoDeTabela(
  config: ConfigPrecos,
  estadia: { checkin: DataISO; checkout: DataISO; hospedes: number },
): ResultadoCotacao {
  const semMinimo = (periodo: ConfigPrecos["feriados"][number]) => ({ ...periodo, minNoites: 1 });
  return calcularCotacao(
    {
      ...config,
      minNoitesPadrao: 1,
      maxNoites: MAX_NOITES_PERMITIDO,
      feriados: config.feriados.map(semMinimo),
      temporadas: config.temporadas.map(semMinimo),
    },
    { ...estadia, hoje: estadia.checkin, configGeral: { antecedenciaMinimaDias: 0, janelaReservaMeses: 1 } },
  );
}

/**
 * Troca o total pelo valor combinado (RN8). O detalhamento vira uma única linha, então a soma
 * das linhas continua igual ao total.
 */
export function comValorCombinado(tabela: Cotacao, totalCentavos: number): Cotacao {
  return {
    ...tabela,
    subtotalDiariasCentavos: totalCentavos,
    acrescimoHospedesCentavos: 0,
    descontoCentavos: 0,
    taxaLimpezaCentavos: 0,
    totalCentavos,
    detalhamento: [{ tipo: "VALOR_COMBINADO", rotulo: "Valor combinado com o hóspede", valorCentavos: totalCentavos }],
  };
}

/** Quem já saiu antes de hoje nasce `CONCLUIDA` (RN2); o resto nasce `CONFIRMADA` (RN1). */
export function statusDaReservaManual(checkout: DataISO, hoje: DataISO): "CONFIRMADA" | "CONCLUIDA" {
  return compararDatas(checkout, hoje) < 0 ? "CONCLUIDA" : "CONFIRMADA";
}
