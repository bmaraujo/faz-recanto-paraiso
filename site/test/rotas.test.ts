import { describe, expect, it } from "vitest";

import { CAMINHO_SHELL_DETALHE, extrairSlugDoCaminho, reescreverRota } from "../src/lib/rotas";

describe("rotas do detalhe", () => {
  it("extrai o slug com e sem barra final", () => {
    expect(extrairSlugDoCaminho("/casas/casa-do-lago")).toBe("casa-do-lago");
    expect(extrairSlugDoCaminho("/casas/casa-do-lago/")).toBe("casa-do-lago");
  });

  it.each(["/casas", "/casas/", "/", "/casas/Casa_Do_Lago", "/casas/a/b", "/casas/-x", "/outra/casa-do-lago", "/casas/../admin"])(
    "não trata %s como casa",
    (caminho) => {
      expect(extrairSlugDoCaminho(caminho)).toBeUndefined();
      expect(reescreverRota(caminho)).toBe(caminho);
    },
  );

  it("reescreve /casas/<slug> para o shell, inclusive slug 'detalhe'", () => {
    expect(reescreverRota("/casas/casa-do-lago")).toBe(CAMINHO_SHELL_DETALHE);
    expect(reescreverRota("/casas/detalhe")).toBe(CAMINHO_SHELL_DETALHE);
  });

  it("o shell não é, ele mesmo, uma rota de casa", () => {
    expect(extrairSlugDoCaminho(CAMINHO_SHELL_DETALHE)).toBeUndefined();
  });
});
