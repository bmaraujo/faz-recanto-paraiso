/**
 * Executa o código real da CloudFront Function (o mesmo texto que vai para a AWS)
 * e confere com a regra do site, `reescreverRota`, para as duas não divergirem.
 */
import { ehSlugValido } from "@recanto/shared/slug";
import { describe, expect, it } from "vitest";

import { CODIGO_FUNCAO_REESCRITA } from "../lib/constructs/funcao-reescrita-de-rota.js";

type Evento = { request: { uri: string } };
const executar = new Function(`${CODIGO_FUNCAO_REESCRITA}; return handler;`)() as (e: Evento) => { uri: string };
const reescrever = (uri: string): string => executar({ request: { uri } }).uri;

describe("CloudFront Function de reescrita", () => {
  it.each([
    ["/casas/chale-do-lago", "/detalhe-da-casa/index.html"],
    ["/casas/chale-do-lago/", "/detalhe-da-casa/index.html"],
  ])("%s abre o shell do detalhe", (entrada, saida) => {
    expect(reescrever(entrada)).toBe(saida);
  });

  it.each([
    ["/", "/index.html"],
    ["/casas", "/casas/index.html"],
    ["/casas/", "/casas/index.html"],
    ["/detalhe-da-casa/", "/detalhe-da-casa/index.html"],
    ["/localizacao", "/localizacao/index.html"],
  ])("%s vira o index.html da pasta", (entrada, saida) => {
    expect(reescrever(entrada)).toBe(saida);
  });

  it.each(["/_astro/Calendario.abc123.js", "/img/entrada-retrato-480.webp", "/favicon.svg", "/404.html", "/robots.txt"])(
    "arquivo com extensão (%s) passa intacto",
    (arquivo) => {
      expect(reescrever(arquivo)).toBe(arquivo);
    },
  );

  it("slug inválido não abre o shell (vai para a pasta e dá 404)", () => {
    expect(reescrever("/casas/AB")).toBe("/casas/AB/index.html");
    expect(reescrever("/casas/x--y")).not.toBe("/detalhe-da-casa/index.html");
    expect(reescrever(`/casas/${"a".repeat(61)}`)).not.toBe("/detalhe-da-casa/index.html");
  });

  it("concorda com ehSlugValido para uma amostra de slugs", () => {
    for (const slug of ["lago", "chale-do-lago", "a-b-c", "ab", "A-b", "a_b", "a--b", "-ab", "ab-", "casa1", "x".repeat(60), "x".repeat(61)]) {
      const abreShell = reescrever(`/casas/${slug}`) === "/detalhe-da-casa/index.html";
      expect(abreShell, slug).toBe(ehSlugValido(slug));
    }
  });

  it.each(["/admin", "/admin/", "/admin/casas", "/admin/casas/01HQABC", "/admin/callback", "/admin/reservas/nova"])(
    "%s abre o shell do backoffice (SPA)",
    (entrada) => {
      expect(reescrever(entrada)).toBe("/admin/index.html");
    },
  );

  it.each(["/admin/config.json", "/admin/index.html"])("arquivo do admin (%s) passa intacto", (arquivo) => {
    expect(reescrever(arquivo)).toBe(arquivo);
  });

  it.each(["/administrador", "/adminx", "/casas/admin"])("%s não é do admin", (entrada) => {
    expect(reescrever(entrada)).not.toBe("/admin/index.html");
  });
});
