/**
 * Contato direto por WhatsApp (UC-P07).
 *
 * É só um link `wa.me`: nenhum script de terceiro (RN8), porque o widget oficial
 * derrubaria o Lighthouse. A mensagem nasce do contexto da página (RN2) e nunca
 * contém token de acesso (RN4) — esta função nem recebe um.
 */
import { TAMANHO_MAXIMO_MENSAGEM, mensagemDeCasa, montarUrlWhatsApp } from "@recanto/shared/whatsapp";

export { TAMANHO_MAXIMO_MENSAGEM, montarUrlWhatsApp };

export type ContextoWhatsApp =
  | { tipo: "home" }
  | { tipo: "lista" }
  | { tipo: "casa"; nomeDaCasa: string; checkin?: string; checkout?: string };

const MENSAGEM_PADRAO: Record<"home" | "lista", string> = {
  home: "Olá! Vi o site do Recanto Paraíso e gostaria de informações sobre aluguel.",
  lista: "Olá! Vi as casas no site do Recanto Paraíso e gostaria de informações.",
};

export function montarMensagem(contexto: ContextoWhatsApp): string {
  const mensagem = contexto.tipo === "casa" ? mensagemDeCasa(contexto) : MENSAGEM_PADRAO[contexto.tipo];
  return mensagem.slice(0, TAMANHO_MAXIMO_MENSAGEM);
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
