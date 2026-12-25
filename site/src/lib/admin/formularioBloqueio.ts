/**
 * Regras da tela de bloqueios (UC-A05) que não dependem da tela: validar o que o admin escolheu,
 * mostrar quantas noites serão bloqueadas, traduzir os conflitos do servidor e enviar um bloqueio
 * por casa. Funções puras (ou com a chamada à API injetada), para testar sem montar a tela.
 *
 * O servidor repete toda checagem (RN2, RN3, RN4, RN6): aqui só se avisa antes, para o admin
 * corrigir sem esperar uma resposta.
 */
import {
  MAX_NOITES_BLOQUEIO,
  MOTIVO_BLOQUEIO_TAMANHO_MAXIMO,
  MOTIVO_BLOQUEIO_TAMANHO_MINIMO,
} from "@recanto/shared/bloqueio-schema";
import {
  compararDatas,
  diferencaEmDias,
  ehDataValida,
  formatarDataPtBr,
  noitesDePeriodoInclusivo,
  type DataISO,
} from "@recanto/shared/datas";

import { ErroAdmin, type BloqueioCriado, type ConflitoDeBloqueio } from "./apiAdmin";

export { MAX_NOITES_BLOQUEIO };

export interface FormularioDeBloqueio {
  casaIds: string[];
  inicio: string;
  fim: string;
  motivo: string;
}

export type CampoDeBloqueio = "casaIds" | "inicio" | "fim" | "motivo";

export interface AnaliseDeBloqueio {
  /** O que está errado no que já foi preenchido: aparece na hora. */
  erros: Partial<Record<CampoDeBloqueio, string>>;
  /** O que ainda não foi preenchido: só aparece depois da primeira tentativa de enviar. */
  faltando: Partial<Record<CampoDeBloqueio, string>>;
  /** As noites de `[inicio, fim]`; vazio se o período não vale ou passa do limite. */
  noites: DataISO[];
  /** A5: o início já passou (permitido, com aviso). */
  noPassado: boolean;
  podeEnviar: boolean;
}

export const formularioDeBloqueioVazio = (casaIds: string[] = []): FormularioDeBloqueio => ({
  casaIds,
  inicio: "",
  fim: "",
  motivo: "",
});

export function textoDeNoites(total: number): string {
  return total === 1 ? "1 noite" : `${String(total)} noites`;
}

/** Mesma frase do servidor (`MAXIMO_NOITES`), para a orientação ser a mesma em qualquer caminho. */
const mensagemDeLimite = (total: number): string =>
  `Bloqueie em períodos de até ${String(MAX_NOITES_BLOQUEIO)} noites. Este tem ${String(total)}; divida em dois ou mais bloqueios.`;

function analisarMotivo(motivo: string): { erro?: string; faltando?: string } {
  const tamanho = motivo.trim().length;
  if (tamanho === 0) return { faltando: "Informe o motivo (uso interno)." };
  if (tamanho < MOTIVO_BLOQUEIO_TAMANHO_MINIMO) {
    return { erro: `O motivo precisa de pelo menos ${String(MOTIVO_BLOQUEIO_TAMANHO_MINIMO)} caracteres.` };
  }
  if (tamanho > MOTIVO_BLOQUEIO_TAMANHO_MAXIMO) {
    return { erro: `O motivo pode ter no máximo ${String(MOTIVO_BLOQUEIO_TAMANHO_MAXIMO)} caracteres.` };
  }
  return {};
}

/** `hoje` entra por parâmetro: a regra do "passado" não pode depender do relógio do teste. */
export function analisarBloqueio(formulario: FormularioDeBloqueio, hoje: DataISO): AnaliseDeBloqueio {
  const erros: AnaliseDeBloqueio["erros"] = {};
  const faltando: AnaliseDeBloqueio["faltando"] = {};

  if (formulario.casaIds.length === 0) faltando.casaIds = "Escolha ao menos uma casa.";

  const inicioValido = ehDataValida(formulario.inicio);
  const fimValido = ehDataValida(formulario.fim);
  if (formulario.inicio === "") faltando.inicio = "Informe a data de início.";
  else if (!inicioValido) erros.inicio = "Data de início inválida.";
  if (formulario.fim === "") faltando.fim = "Informe a data final.";
  else if (!fimValido) erros.fim = "Data final inválida.";

  let noites: DataISO[] = [];
  if (inicioValido && fimValido) {
    const total = diferencaEmDias(formulario.inicio, formulario.fim) + 1;
    if (total < 1) erros.fim = "A data final não pode ser anterior à de início.";
    else if (total > MAX_NOITES_BLOQUEIO) erros.fim = mensagemDeLimite(total);
    else noites = noitesDePeriodoInclusivo(formulario.inicio, formulario.fim);
  }

  const motivo = analisarMotivo(formulario.motivo);
  if (motivo.erro !== undefined) erros.motivo = motivo.erro;
  if (motivo.faltando !== undefined) faltando.motivo = motivo.faltando;

  return {
    erros,
    faltando,
    noites,
    noPassado: inicioValido && compararDatas(formulario.inicio, hoje) < 0,
    podeEnviar: Object.keys(erros).length === 0 && Object.keys(faltando).length === 0,
  };
}

const diaDe = (data: DataISO): string => data.slice(8, 10);
const mesDe = (data: DataISO): string => data.slice(0, 7);

/**
 * A confirmação visual do período (UC-A05, Interface): "10, 11, 12, 13, 14, 15". O admin vê as
 * noites exatas e não confunde fim inclusivo com check-out. Períodos longos viram "de X a Y",
 * porque uma lista de 40 datas não ajuda ninguém a conferir.
 */
export function resumoDasNoites(noites: readonly DataISO[]): string {
  const primeira = noites[0];
  const ultima = noites[noites.length - 1];
  if (primeira === undefined || ultima === undefined) return "";
  if (noites.length > 14) return `de ${formatarDataPtBr(primeira)} a ${formatarDataPtBr(ultima)}`;
  // No mesmo mês só os dias bastam; atravessando meses, o dia sozinho enganaria ("30, 31, 01").
  return mesDe(primeira) === mesDe(ultima)
    ? noites.map(diaDe).join(", ")
    : noites.map((noite) => `${diaDe(noite)}/${noite.slice(5, 7)}`).join(", ");
}

/** "10 a 15/12/2026", "28/12/2026 a 03/01/2027" ou "10/12/2026" (uma noite). */
export function periodoPorExtenso(inicio: DataISO, fim: DataISO): string {
  if (inicio === fim) return formatarDataPtBr(inicio);
  if (mesDe(inicio) === mesDe(fim)) return `${diaDe(inicio)} a ${formatarDataPtBr(fim)}`;
  return `${formatarDataPtBr(inicio)} a ${formatarDataPtBr(fim)}`;
}

// ---------------------------------------------------------------------------
// Conflitos (E2, E3 e bloqueio sobre bloqueio)
// ---------------------------------------------------------------------------

const NOME_DO_CANAL: Record<string, string> = { AIRBNB: "Airbnb", BOOKING: "Booking" };

/** Uma linha por noite em conflito, na linguagem de quem vai resolver. */
export function textoDoConflito(conflito: ConflitoDeBloqueio): string {
  const data = formatarDataPtBr(conflito.data);
  switch (conflito.tipo) {
    case "RESERVA":
      return `${data}: reserva ${conflito.status === "CONFIRMADA" ? "confirmada" : "solicitada"}`;
    case "EXTERNO":
      return `${data}: reserva de outra plataforma (${NOME_DO_CANAL[conflito.canal] ?? conflito.canal})`;
    case "BLOQUEIO":
      return `${data}: já bloqueada`;
  }
}

const TIPOS_DE_CONFLITO = new Set(["RESERVA", "EXTERNO", "BLOQUEIO"]);

function ehConflito(valor: unknown): valor is ConflitoDeBloqueio {
  if (typeof valor !== "object" || valor === null) return false;
  const { data, tipo } = valor as { data?: unknown; tipo?: unknown };
  return typeof data === "string" && ehDataValida(data) && typeof tipo === "string" && TIPOS_DE_CONFLITO.has(tipo);
}

/** Os conflitos que o `409 DATAS_INDISPONIVEIS` trouxe; o que não tiver a forma esperada é ignorado. */
export function conflitosDoErro(erro: unknown): ConflitoDeBloqueio[] {
  if (!(erro instanceof ErroAdmin)) return [];
  const conflitos = erro.corpo?.detalhes["conflitos"];
  return Array.isArray(conflitos) ? conflitos.filter(ehConflito) : [];
}

/**
 * Só vale oferecer "bloquear só as noites livres" (A6) quando há o que bloquear: todos os
 * conflitos são bloqueios e sobra ao menos uma noite. Com reserva no meio a resposta é sempre
 * "cancele a reserva antes" (RN4), nunca "ignore".
 */
export function podeIgnorarNoitesBloqueadas(conflitos: readonly ConflitoDeBloqueio[], totalNoites: number): boolean {
  return (
    conflitos.length > 0 &&
    conflitos.length < totalNoites &&
    conflitos.every((conflito) => conflito.tipo === "BLOQUEIO")
  );
}

// ---------------------------------------------------------------------------
// Envio: um bloqueio por casa (A2)
// ---------------------------------------------------------------------------

export type ResultadoPorCasa =
  | { casaId: string; estado: "criado"; bloqueio: BloqueioCriado }
  | { casaId: string; estado: "conflito"; mensagem: string; conflitos: ConflitoDeBloqueio[] }
  | { casaId: string; estado: "erro"; erro: unknown }
  /** Não foi enviada porque uma falha anterior (rede, sessão) já mostrou que o resto também falharia. */
  | { casaId: string; estado: "nao-enviada" };

export interface DadosDoBloqueio {
  inicio: DataISO;
  fim: DataISO;
  motivo: string;
  ignorarNoitesBloqueadas?: boolean;
}

/** Erros que dizem respeito só àquela casa: o envio das outras segue. */
const ERROS_DE_UMA_CASA = new Set(["CONFLITO", "VALIDACAO", "NAO_ENCONTRADO"]);

/**
 * Cria um bloqueio por casa, uma de cada vez (são poucas casas, e a ordem do resultado é a da
 * tela). Conflito, dado recusado e casa removida são resultado daquela casa e o envio segue;
 * qualquer outra falha (rede, sessão, servidor) interrompe e marca as restantes como "não
 * enviadas", porque repetir só pioraria.
 */
export async function enviarBloqueios(
  criar: (casaId: string, dados: DadosDoBloqueio) => Promise<BloqueioCriado>,
  casaIds: readonly string[],
  dados: DadosDoBloqueio,
): Promise<ResultadoPorCasa[]> {
  const resultados: ResultadoPorCasa[] = [];
  let interrompido = false;

  for (const casaId of casaIds) {
    if (interrompido) {
      resultados.push({ casaId, estado: "nao-enviada" });
      continue;
    }
    try {
      resultados.push({ casaId, estado: "criado", bloqueio: await criar(casaId, dados) });
    } catch (erro) {
      if (erro instanceof ErroAdmin && erro.tipo === "CONFLITO") {
        resultados.push({
          casaId,
          estado: "conflito",
          mensagem: erro.corpo?.mensagem ?? "Há conflito nesse período.",
          conflitos: conflitosDoErro(erro),
        });
        continue;
      }
      resultados.push({ casaId, estado: "erro", erro });
      interrompido = !(erro instanceof ErroAdmin && ERROS_DE_UMA_CASA.has(erro.tipo));
    }
  }
  return resultados;
}
