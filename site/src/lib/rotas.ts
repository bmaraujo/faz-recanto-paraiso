/**
 * Roteamento do detalhe de uma casa.
 *
 * O site é estático e os slugs vêm do banco, então não existe uma página gerada
 * por casa. Há UM shell (`/detalhe-da-casa/`) que lê o slug da URL no navegador, e
 * a rota `/casas/<slug>` é reescrita para ele — no CloudFront por uma
 * CloudFront Function, no servidor de desenvolvimento por um middleware do Vite.
 * As duas usam esta mesma função, para a regra não divergir.
 *
 * O shell não vive sob `/casas/` de propósito: um slug como "detalhe" colidiria
 * com o nome do shell. `/detalhe-da-casa/` nunca é um `/casas/<slug>`.
 */
import { ehSlugValido } from "@recanto/shared/slug";

export const CAMINHO_SHELL_DETALHE = "/detalhe-da-casa/";

const PREFIXO_CASAS = "/casas/";

/**
 * O slug de `/casas/<slug>` (com ou sem barra final), ou `undefined` se o caminho
 * não é de uma casa. Slug fora do formato é "não é de uma casa": nunca chega à API.
 */
export function extrairSlugDoCaminho(caminho: string): string | undefined {
  if (!caminho.startsWith(PREFIXO_CASAS)) return undefined;
  const resto = caminho.slice(PREFIXO_CASAS.length).replace(/\/$/, "");
  return ehSlugValido(resto) ? resto : undefined;
}

/** Devolve o caminho do shell para `/casas/<slug>`; qualquer outro caminho passa intacto. */
export function reescreverRota(caminho: string): string {
  return extrairSlugDoCaminho(caminho) === undefined ? caminho : CAMINHO_SHELL_DETALHE;
}

export function caminhoDaCasa(slug: string): string {
  return `${PREFIXO_CASAS}${slug}`;
}
