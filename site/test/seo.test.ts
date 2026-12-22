import { describe, expect, it } from "vitest";

import { definirNoindex } from "../src/lib/seo";

/** Documento mínimo: o que `definirNoindex` toca, sem precisar de jsdom. */
function criarDocumento() {
  const metas: { name: string; content: string; remove(): void; setAttribute(n: string, v: string): void }[] = [];
  const documento = {
    head: { append: (meta: (typeof metas)[number]) => metas.push(meta) },
    querySelector: (seletor: string) => (seletor === 'meta[name="robots"]' ? (metas[0] ?? null) : null),
    createElement: () => {
      const meta = {
        name: "",
        content: "",
        remove: () => metas.splice(metas.indexOf(meta), 1),
        setAttribute: (_: string, valor: string) => {
          meta.content = valor;
        },
      };
      return meta;
    },
  };
  return { documento: documento as unknown as Document, metas };
}

describe("definirNoindex", () => {
  it("insere a meta uma vez e a remove quando a casa existe", () => {
    const { documento, metas } = criarDocumento();

    definirNoindex(documento, true);
    definirNoindex(documento, true);
    expect(metas).toHaveLength(1);
    expect(metas[0]).toMatchObject({ name: "robots", content: "noindex" });

    definirNoindex(documento, false);
    expect(metas).toHaveLength(0);
  });

  it("desativar sem meta existente não faz nada", () => {
    const { documento, metas } = criarDocumento();
    definirNoindex(documento, false);
    expect(metas).toHaveLength(0);
  });
});
