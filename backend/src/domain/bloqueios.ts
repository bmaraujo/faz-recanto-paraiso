/**
 * Regras de bloqueio de datas (UC-A05): quais noites um bloqueio ocupa, o que
 * impede de criá-lo e quais noites a remoção pode apagar.
 *
 * Funções puras sobre dados já lidos — não tocam o banco. A decisão de produto
 * central do UC (E2/RN4) mora aqui: bloquear NUNCA passa por cima de reserva
 * nem de evento externo; o admin tem de cancelar a reserva antes.
 */
import {
  compararDatas,
  diferencaEmDias,
  noitesDePeriodoInclusivo,
  ocupacaoEstaAtiva,
  type DataISO,
  type TipoOcupacao,
} from "@recanto/shared";

/** RN3: 1 item do bloqueio + 60 noites = 61, dentro dos 100 de uma transação. */
export const MAX_NOITES_BLOQUEIO = 60;

/** Janela máxima de `GET /api/admin/bloqueios`. */
export const MAX_MESES_LISTAGEM_BLOQUEIOS = 13;

/**
 * Um bloqueio como é persistido (`BLOQUEIO#<bloqueioId>/META`).
 *
 * `inicio`/`fim` são o que o admin pediu; `noites` são as noites que ele de
 * fato ocupa — podem ser menos (A6: noites já bloqueadas ignoradas). A remoção
 * usa `noites`, não o intervalo.
 */
export interface Bloqueio {
  bloqueioId: string;
  casaId: string;
  inicio: DataISO;
  fim: DataISO;
  motivo: string;
  noites: DataISO[];
  criadoEm: string;
  criadoPor: string;
}

// ---------------------------------------------------------------------------
// O período (RN1, RN2, RN3)
// ---------------------------------------------------------------------------

export type ErroPeriodoBloqueio = {
  codigo: "INTERVALO_INVALIDO" | "MAXIMO_NOITES";
  mensagem: string;
};

export type ResultadoPeriodoBloqueio =
  | { ok: true; noites: DataISO[] }
  | { ok: false; erro: ErroPeriodoBloqueio };

/**
 * As noites de `[inicio, fim]`, ambos INCLUSIVOS (RN1): "de 10 a 15" são 6
 * noites. É deliberadamente uma função diferente de `noitesDe(checkin,
 * checkout)`, que exclui o último dia — misturar as duas bloqueia um dia a
 * mais ou a menos (armadilha nº 1 do UC).
 *
 * A contagem é checada ANTES de gerar as datas, para um período absurdo
 * ("de 2026 a 2099") responder `MAXIMO_NOITES` em vez de gerar milhares de
 * datas ou estourar o limite técnico de `noitesDePeriodoInclusivo`.
 */
export function calcularNoitesDoBloqueio(inicio: DataISO, fim: DataISO): ResultadoPeriodoBloqueio {
  const diasEntre = diferencaEmDias(inicio, fim);
  if (diasEntre < 0) {
    return {
      ok: false,
      erro: { codigo: "INTERVALO_INVALIDO", mensagem: "A data final não pode ser anterior à inicial." },
    };
  }

  const totalNoites = diasEntre + 1;
  if (totalNoites > MAX_NOITES_BLOQUEIO) {
    return {
      ok: false,
      erro: {
        codigo: "MAXIMO_NOITES",
        mensagem: `Bloqueie em períodos de até ${MAX_NOITES_BLOQUEIO} noites. Este tem ${totalNoites}; divida em dois ou mais bloqueios.`,
      },
    };
  }

  return { ok: true, noites: noitesDePeriodoInclusivo(inicio, fim) };
}

/** A5: bloqueio que começa antes de hoje é permitido (registro histórico), com aviso. */
export function ehBloqueioNoPassado(inicio: DataISO, hoje: DataISO): boolean {
  return compararDatas(inicio, hoje) < 0;
}

// ---------------------------------------------------------------------------
// Quem já ocupa as noites (RN4, RN5)
// ---------------------------------------------------------------------------

/** Uma noite ocupada como vem do banco, COM `tipo` e `refId` — só o backoffice vê isto. */
export interface OcupacaoDetalhada {
  data: DataISO;
  tipo: TipoOcupacao;
  /** `reservaId`, `bloqueioId` ou `<canal>:<uid do VEVENT>`. */
  refId: string;
  pendente?: boolean;
  expiraEm?: string;
}

/** O que o admin vê no `409 DATAS_INDISPONIVEIS`: quem ocupa a noite, em termos acionáveis. */
export type ConflitoBloqueio =
  | { data: DataISO; tipo: "RESERVA"; reservaId: string; status: "SOLICITADA" | "CONFIRMADA" }
  | { data: DataISO; tipo: "EXTERNO"; canal: string }
  | { data: DataISO; tipo: "BLOQUEIO"; bloqueioId: string };

/** `split` sempre devolve ao menos um elemento, mesmo para texto sem `:`. */
function canalDe(refIdExterno: string): string {
  return refIdExterno.split(":", 1)[0] as string;
}

function paraConflito(ocupacao: OcupacaoDetalhada): ConflitoBloqueio {
  switch (ocupacao.tipo) {
    case "RESERVA":
      return {
        data: ocupacao.data,
        tipo: "RESERVA",
        reservaId: ocupacao.refId,
        // `pendente` só existe enquanto a reserva está SOLICITADA (modelo de dados, seção 3).
        status: ocupacao.pendente === true ? "SOLICITADA" : "CONFIRMADA",
      };
    case "EXTERNO":
      // `<canal>:<uid>`: o uid do VEVENT é ruído para o admin (e não é dado dele).
      return { data: ocupacao.data, tipo: "EXTERNO", canal: canalDe(ocupacao.refId) };
    case "BLOQUEIO":
      return { data: ocupacao.data, tipo: "BLOQUEIO", bloqueioId: ocupacao.refId };
  }
}

export type DecisaoBloqueio =
  | { ok: true; noitesParaBloquear: DataISO[]; noitesIgnoradas: DataISO[] }
  | { ok: false; conflitos: ConflitoBloqueio[] };

/**
 * Decide o que fazer com `noites` dado quem já as ocupa.
 *
 * - Noite livre → bloqueia.
 * - Pendência VENCIDA → bloqueia (RN5): para o sistema ela já não ocupa nada
 *   (`ocupacaoEstaAtiva`, R4), e a condição de escrita no banco permite trocá-la.
 * - Reserva ou evento externo ativos → conflito, sempre (RN4).
 * - Outro bloqueio ativo → conflito, a menos que o admin tenha pedido para
 *   ignorar noites já bloqueadas (A6); aí elas voltam em `noitesIgnoradas`,
 *   para o resultado ser informado e nunca silencioso.
 *
 * Se ignorar deixaria ZERO noites para bloquear (tudo já bloqueado), o
 * resultado é conflito: devolver `201` de um bloqueio vazio não serve a ninguém.
 */
export function decidirBloqueio(
  noites: readonly DataISO[],
  ocupacoes: readonly OcupacaoDetalhada[],
  agora: Date,
  ignorarNoitesBloqueadas: boolean,
): DecisaoBloqueio {
  const porData = new Map(ocupacoes.map((ocupacao) => [ocupacao.data, ocupacao]));

  const livres: DataISO[] = [];
  const conflitos: ConflitoBloqueio[] = [];

  for (const noite of noites) {
    const ocupacao = porData.get(noite);
    if (ocupacao === undefined || !ocupacaoEstaAtiva(ocupacao, agora)) {
      livres.push(noite);
    } else {
      conflitos.push(paraConflito(ocupacao));
    }
  }

  if (conflitos.length === 0) {
    return { ok: true, noitesParaBloquear: livres, noitesIgnoradas: [] };
  }

  const soBloqueios = conflitos.every((conflito) => conflito.tipo === "BLOQUEIO");
  if (ignorarNoitesBloqueadas && soBloqueios && livres.length > 0) {
    return {
      ok: true,
      noitesParaBloquear: livres,
      noitesIgnoradas: conflitos.map((conflito) => conflito.data),
    };
  }

  return { ok: false, conflitos };
}

/**
 * Texto do `409` para o admin. Reserva tem prioridade na mensagem: é a que
 * exige uma ação dele (cancelar antes de bloquear, E2).
 */
export function mensagemDeConflito(conflitos: readonly ConflitoBloqueio[]): string {
  if (conflitos.some((conflito) => conflito.tipo === "RESERVA")) {
    return "Há reservas nesse período. Cancele a reserva antes de bloquear.";
  }
  if (conflitos.some((conflito) => conflito.tipo === "EXTERNO")) {
    return "Há reservas de outra plataforma nesse período.";
  }
  if (conflitos.length > 0) {
    return "Todas as noites informadas, ou parte delas, já estão bloqueadas.";
  }
  return "As datas mudaram enquanto o bloqueio era criado. Tente novamente.";
}

// ---------------------------------------------------------------------------
// Remoção (RN8, E9)
// ---------------------------------------------------------------------------

/**
 * As noites que a remoção pode apagar: só as que ainda pertencem a ESTE
 * bloqueio (`tipo = BLOQUEIO` e `refId = bloqueioId`). Filtrar antes evita que
 * uma noite que mudou de dono (E9) derrube a transação inteira ou, pior, seja
 * apagada de quem agora a ocupa.
 */
export function noitesProprias(
  ocupacoes: readonly OcupacaoDetalhada[],
  bloqueioId: string,
): DataISO[] {
  return ocupacoes
    .filter((ocupacao) => ocupacao.tipo === "BLOQUEIO" && ocupacao.refId === bloqueioId)
    .map((ocupacao) => ocupacao.data)
    .sort(compararDatas);
}
