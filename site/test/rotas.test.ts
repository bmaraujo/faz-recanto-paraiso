import { describe, expect, it } from "vitest";

import { CAMINHO_SHELL_ADMIN, CAMINHO_SHELL_DETALHE, extrairSlugDoCaminho, reescreverRota } from "../src/lib/rotas";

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

describe("rotas do backoffice (SPA em /admin)", () => {
  it.each(["/admin", "/admin/", "/admin/casas", "/admin/casas/01HQABC", "/admin/callback", "/admin/reservas/nova"])(
    "%s abre o shell do admin",
    (caminho) => {
      expect(reescreverRota(caminho)).toBe(CAMINHO_SHELL_ADMIN);
    },
  );

  it.each(["/admin/config.json", "/admin/index.html", "/admin/algo.js"])("arquivo (%s) passa intacto", (caminho) => {
    expect(reescreverRota(caminho)).toBe(caminho);
  });

  it.each(["/administrador", "/administracao/casas", "/adminx", "/casas/admin", "/"])(
    "%s não é do admin (só /admin e /admin/*)",
    (caminho) => {
      expect(reescreverRota(caminho)).not.toBe(CAMINHO_SHELL_ADMIN);
    },
  );
});
