/**
 * Regras de slug sem dependências: o site importa este arquivo direto (`@recanto/shared/slug`)
 * para não levar o `zod` junto para o navegador.
 */

/** RN5: formato e tamanho do slug. Único (RN3) e imutável após publicar (RN4) —
 * as duas regras que exigem banco e por isso não estão aqui. */
export const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SLUG_TAMANHO_MINIMO = 3;
export const SLUG_TAMANHO_MAXIMO = 60;

/**
 * Slug no formato e no tamanho que o sistema aceita gravar. Serve de porteiro para
 * quem **lê** por slug (rota pública): um valor fora disso nunca foi salvo, então nem
 * vale uma ida ao banco. `SLUG_REGEX` sozinho não limita o tamanho.
 */
export function ehSlugValido(slug: string): boolean {
  return (
    slug.length >= SLUG_TAMANHO_MINIMO && slug.length <= SLUG_TAMANHO_MAXIMO && SLUG_REGEX.test(slug)
  );
}
