/**
 * Contato direto por WhatsApp (UC-P07).
 *
 * É só um link `wa.me`: nenhum script de terceiro (RN8), porque o widget oficial
 * derrubaria o Lighthouse. A mensagem nasce do contexto da página (RN2) e nunca
 * contém token de acesso (RN4) — esta função nem recebe um.
 */
import { formatarDataPtBr } from "@recanto/shared/datas";

/** E3: mensagem longa demais é cortada ANTES do encode. */
export const TAMANHO_MAXIMO_MENSAGEM = 500;

export type ContextoWhatsApp =
  | { tipo: "home" }
  | { tipo: "lista" }
  | { tipo: "casa"; nomeDaCasa: string; checkin?: string; checkout?: string };

const MENSAGEM_PADRAO: Record<"home" | "lista", string> = {
  home: "Olá! Vi o site do Recanto Paraíso e gostaria de informações sobre aluguel.",
  lista: "Olá! Vi as casas no site do Recanto Paraíso e gostaria de informações.",
};

function mensagemDaCasa(contexto: Extract<ContextoWhatsApp, { tipo: "casa" }>): string {
  if (contexto.checkin !== undefined && contexto.checkout !== undefined) {
    const periodo = `${formatarDataPtBr(contexto.checkin)} a ${formatarDataPtBr(contexto.checkout)}`;
    return `Olá! Tenho interesse na ${contexto.nomeDaCasa} de ${periodo}. Está disponível?`;
  }
  return `Olá! Tenho interesse na ${contexto.nomeDaCasa}. Poderia me passar mais informações?`;
}

export function montarMensagem(contexto: ContextoWhatsApp): string {
  const mensagem = contexto.tipo === "casa" ? mensagemDaCasa(contexto) : MENSAGEM_PADRAO[contexto.tipo];
  return mensagem.slice(0, TAMANHO_MAXIMO_MENSAGEM);
}

/** E.164 tem de 8 a 15 dígitos no total (sem o `+`); o Brasil com DDD fica em 12 ou 13. */
const DIGITOS_MINIMO = 8;
const DIGITOS_MAXIMO = 15;

/**
 * O link `wa.me` ou `undefined` se não há número usável (A4: sem número, o botão
 * simplesmente não existe). O número é guardado em E.164 e vai para a URL só com
 * dígitos (RN1).
 */
export function montarUrlWhatsApp(numero: string | undefined, mensagem: string): string | undefined {
  const digitos = (numero ?? "").replace(/\D/g, "");
  if (digitos.length < DIGITOS_MINIMO || digitos.length > DIGITOS_MAXIMO) return undefined;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(mensagem)}`;
}

// ---------------------------------------------------------------------------
// Contexto compartilhado entre ilhas
// ---------------------------------------------------------------------------

/**
 * O botão flutuante e o detalhe da casa são ilhas separadas. Quem sabe o nome da
 * casa é o detalhe; quem monta o link é o botão. Um pub/sub mínimo em módulo liga
 * os dois sem trazer uma biblioteca de estado.
 */
type Ouvinte = (contexto: ContextoWhatsApp) => void;

let contextoAtual: ContextoWhatsApp = { tipo: "home" };
const ouvintes = new Set<Ouvinte>();

export function definirContextoWhatsApp(contexto: ContextoWhatsApp): void {
  contextoAtual = contexto;
  for (const ouvinte of ouvintes) ouvinte(contexto);
}

export function lerContextoWhatsApp(): ContextoWhatsApp {
  return contextoAtual;
}

/** Devolve a função que cancela a assinatura. */
export function assinarContextoWhatsApp(ouvinte: Ouvinte): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}
