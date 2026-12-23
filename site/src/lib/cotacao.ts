/**
 * Cotação no navegador (UC-P03). Duas fontes, uma regra:
 *
 *  - LOCAL: a MESMA `calcularCotacao` do servidor, com a configuração que a API
 *    pública publicou. Instantânea, sem rede. É só uma prévia.
 *  - SERVIDOR: `POST /api/cotacao`. É a autoridade; quando chega, substitui a local.
 *
 * Nenhum valor em dinheiro volta para o servidor: ele recalcula tudo (armadilha 5).
 */
import type { CasaPublicaDetalhe, ConfigGeralPublica, Cotacao } from "@recanto/shared";
import { calcularCotacao, ehErroCotacao, type ResultadoCotacao } from "@recanto/shared/precos";
import { configPrecosDePublicos } from "@recanto/shared/precos-publicos";
import type { DataISO } from "@recanto/shared/datas";

import type { CotacaoDoServidor } from "./api";

export interface EntradaDaCotacao {
  checkin: DataISO;
  checkout: DataISO;
  hospedes: number;
}

export type RegrasDaJanela = Pick<ConfigGeralPublica, "antecedenciaMinimaDias" | "janelaReservaMeses">;

export function cotarLocalmente(
  casa: Pick<CasaPublicaDetalhe, "precos" | "capacidadeMaxima">,
  entrada: EntradaDaCotacao,
  hoje: DataISO,
  regras: RegrasDaJanela,
): ResultadoCotacao | undefined {
  // Resposta em cache de antes de a API expor `tipo`: sem ele não dá para saber se o período
  // é feriado ou temporada, e um total sem eles pareceria certo. Melhor esperar o servidor.
  if (casa.precos.periodosEspeciais.some((periodo) => (periodo.tipo as string | undefined) === undefined)) {
    return undefined;
  }
  return calcularCotacao(configPrecosDePublicos(casa.precos, casa.capacidadeMaxima), {
    ...entrada,
    hoje,
    configGeral: regras,
    // Sem `descontoCentavos`: a cotação pública nunca tem desconto (RN5).
  });
}

/** Chave estável da entrada: liga uma resposta do servidor à pergunta que a originou. */
export function chaveDaEntrada(entrada: EntradaDaCotacao): string {
  return `${entrada.checkin}|${entrada.checkout}|${String(entrada.hospedes)}`;
}

export type EstadoDoServidor =
  | { situacao: "ocioso" }
  | { situacao: "confirmando" }
  | { situacao: "ok"; dados: CotacaoDoServidor }
  /** Rede, timeout ou 5xx (E1/E5): mantém o valor local e não bloqueia ninguém. */
  | { situacao: "falhou" }
  /** 422 (E3): a regra do servidor recusou; a mensagem é para o usuário. */
  | { situacao: "regra"; mensagem: string };

export interface VisaoDaCotacao {
  /** O valor a mostrar: o do servidor quando há, senão o local. Nunca some por causa de rede. */
  cotacao: Cotacao | undefined;
  /** Mensagem de regra (mínimo de noites, capacidade...); `undefined` se não há. */
  erro: string | undefined;
  /** `undefined` enquanto o servidor não confirmou. */
  disponivel: boolean | undefined;
  noitesIndisponiveis: string[];
  confirmando: boolean;
  /** O servidor não respondeu: o valor é só o cálculo local (E1). */
  naoConfirmada: boolean;
}

export function montarVisao(local: ResultadoCotacao | undefined, servidor: EstadoDoServidor): VisaoDaCotacao {
  const cotacaoLocal = local !== undefined && !ehErroCotacao(local) ? local : undefined;
  const erroLocal = local !== undefined && ehErroCotacao(local) ? local.mensagem : undefined;

  if (servidor.situacao === "ok") {
    return {
      cotacao: servidor.dados,
      erro: undefined,
      disponivel: servidor.dados.disponivel,
      noitesIndisponiveis: servidor.dados.noitesIndisponiveis,
      confirmando: false,
      naoConfirmada: false,
    };
  }

  return {
    cotacao: cotacaoLocal,
    // A regra local aparece já; a do servidor (E3) só vale se o cálculo local não achou erro.
    erro: erroLocal ?? (servidor.situacao === "regra" ? servidor.mensagem : undefined),
    disponivel: undefined,
    noitesIndisponiveis: [],
    confirmando: servidor.situacao === "confirmando",
    naoConfirmada: servidor.situacao === "falhou",
  };
}

/** A4: o campo nunca passa da capacidade nem de 1. Texto vazio ou inválido volta ao padrão. */
export function limitarHospedes(valor: number, capacidadeMaxima: number, padrao: number): number {
  if (!Number.isFinite(valor) || !Number.isInteger(valor)) return padrao;
  return Math.min(Math.max(valor, 1), capacidadeMaxima);
}
