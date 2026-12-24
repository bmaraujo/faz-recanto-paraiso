/** Textos do backoffice em pt-BR para o que a API devolve como código. */
import type { ItemFaltandoParaAtivar, ResumoAdminDaCasa, StatusCasa } from "@recanto/shared";

const FUSO = "America/Sao_Paulo";

/** `satisfies` faz o build falhar se um status novo surgir no `shared` sem rótulo. */
const ROTULO_STATUS = {
  RASCUNHO: "Rascunho",
  ATIVA: "Ativa",
  INATIVA: "Inativa",
} as const satisfies Record<StatusCasa, string>;

export function rotuloDoStatus(status: StatusCasa): string {
  return ROTULO_STATUS[status];
}

/**
 * O que falta para a casa poder ser ativada (RN7 de UC-A02). Casa já ativa não tem "pendência":
 * ela já passou por essa checagem. O servidor é quem decide de verdade; isto só explica a lista.
 */
export function pendenciasDaCasa(casa: Pick<ResumoAdminDaCasa, "status" | "completa" | "temPrecos" | "totalFotos">): string[] {
  if (casa.status === "ATIVA" || casa.completa) return [];
  const faltando: string[] = [];
  if (casa.totalFotos === 0) faltando.push("Sem fotos");
  if (!casa.temPrecos) faltando.push("Sem preços válidos");
  // Fotos e preços estão ok, mas o servidor diz que está incompleta: sobra o texto.
  if (faltando.length === 0) faltando.push("Falta o resumo ou a descrição");
  return faltando;
}

/** "11/10/2026 às 18:04", sempre no fuso de São Paulo, qualquer que seja o do navegador. */
export function formatarAtualizacao(iso: string): string {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "—";
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(data);
  const valor = (tipo: string): string => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${valor("day")}/${valor("month")}/${valor("year")} às ${valor("hour")}:${valor("minute")}`;
}

/** O que o servidor lista em `CASA_INCOMPLETA` (RN7), na linguagem de quem vai corrigir. */
const ROTULO_ITEM_FALTANDO = {
  fotos: "adicionar ao menos uma foto",
  fotoPrincipal: "escolher a foto principal",
  textoAlternativo: "preencher o texto alternativo de todas as fotos",
  precos: "configurar preços válidos",
  resumo: "preencher o resumo",
  descricao: "preencher a descrição",
} as const satisfies Record<ItemFaltandoParaAtivar, string>;

/** Item desconhecido (servidor mais novo que a tela) aparece como veio, em vez de sumir. */
export function rotuloDoItemFaltando(item: string): string {
  return (ROTULO_ITEM_FALTANDO as Record<string, string>)[item] ?? item;
}

/** A ação que o botão de status faz em cada estado (UC-A02: "troca em um clique"). */
export const ACAO_DE_STATUS = {
  RASCUNHO: { destino: "ATIVA", rotulo: "Ativar" },
  ATIVA: { destino: "INATIVA", rotulo: "Desativar" },
  INATIVA: { destino: "ATIVA", rotulo: "Reativar" },
} as const satisfies Record<StatusCasa, { destino: StatusCasa; rotulo: string }>;
