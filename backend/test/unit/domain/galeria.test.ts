import type { Foto } from "@recanto/shared";
import { describe, expect, it } from "vitest";

import { editarFoto, excluirFoto, reordenarFotos } from "../../../src/domain/galeria";

function foto(fotoId: string, ordem: number, principal = false): Foto {
  return {
    fotoId,
    chave: `midia/casas/CASA/${fotoId}.webp`,
    largura: 1600,
    altura: 1067,
    bytes: 100_000,
    legenda: `Legenda ${fotoId}`,
    textoAlternativo: `Alt ${fotoId}`,
    ordem,
    principal,
    enviadaEm: "2026-10-11T18:04:00-03:00",
  };
}

const A = foto("A", 10, true);
const B = foto("B", 20);
const C = foto("C", 30);

describe("reordenarFotos (RN15)", () => {
  it("aplica a nova ordem e reescreve as ordens de 10 em 10", () => {
    const resultado = reordenarFotos([A, B, C], ["C", "A", "B"]);

    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.fotos.map((f) => [f.fotoId, f.ordem])).toEqual([
      ["C", 10],
      ["A", 20],
      ["B", 30],
    ]);
  });

  it("não perde nenhum campo das fotos (só a ordem muda)", () => {
    const resultado = reordenarFotos([A, B], ["B", "A"]);

    expect(resultado.ok && resultado.fotos[1]).toEqual({ ...A, ordem: 20 });
  });

  it("não altera o array recebido", () => {
    const original = [A, B, C];
    reordenarFotos(original, ["C", "B", "A"]);

    expect(original.map((f) => f.ordem)).toEqual([10, 20, 30]);
  });

  it("galeria vazia aceita lista vazia", () => {
    expect(reordenarFotos([], [])).toEqual({ ok: true, fotos: [] });
  });

  it("recusa lista que omite uma foto (aceitar apagaria a foto em silêncio)", () => {
    expect(reordenarFotos([A, B, C], ["A", "B"])).toEqual({
      ok: false,
      motivo: "IDS_DIFERENTES_DAS_FOTOS",
    });
  });

  it("recusa lista com id que não existe na galeria", () => {
    expect(reordenarFotos([A, B], ["A", "X"])).toEqual({
      ok: false,
      motivo: "IDS_DIFERENTES_DAS_FOTOS",
    });
  });

  it("recusa lista com id repetido, mesmo com o tamanho certo", () => {
    expect(reordenarFotos([A, B], ["A", "A"])).toEqual({ ok: false, motivo: "IDS_REPETIDOS" });
  });

  it("recusa lista com ids a mais", () => {
    expect(reordenarFotos([A], ["A", "B"])).toMatchObject({ ok: false });
  });
});

describe("editarFoto (RN5, RN7)", () => {
  it("altera só os campos informados", () => {
    const fotos = editarFoto([A, B], "B", { legenda: "Nova" });

    expect(fotos?.[1]).toEqual({ ...B, legenda: "Nova" });
    expect(fotos?.[0]).toEqual(A);
  });

  it("legenda vazia limpa a legenda (não é ignorada)", () => {
    const fotos = editarFoto([A], "A", { legenda: "" });

    expect(fotos?.[0]?.legenda).toBe("");
  });

  it("marcar principal desmarca a anterior na mesma escrita (RN7)", () => {
    const fotos = editarFoto([A, B, C], "C", { principal: true });

    expect(fotos?.filter((f) => f.principal).map((f) => f.fotoId)).toEqual(["C"]);
  });

  it("marcar principal numa foto que já é principal mantém uma só", () => {
    const fotos = editarFoto([A, B], "A", { principal: true });

    expect(fotos?.filter((f) => f.principal)).toHaveLength(1);
  });

  it("principal: false na principal deixa a casa sem principal", () => {
    const fotos = editarFoto([A, B], "A", { principal: false });

    expect(fotos?.some((f) => f.principal)).toBe(false);
  });

  it("principal: false numa foto comum não mexe na principal de outra", () => {
    const fotos = editarFoto([A, B], "B", { principal: false });

    expect(fotos?.[0]?.principal).toBe(true);
  });

  it("editar texto alternativo não mexe na principal", () => {
    const fotos = editarFoto([A, B], "B", { textoAlternativo: "Novo" });

    expect(fotos?.[0]?.principal).toBe(true);
  });

  it("devolve undefined quando a foto não existe", () => {
    expect(editarFoto([A], "X", { legenda: "x" })).toBeUndefined();
  });

  it("não altera o array recebido", () => {
    const original = [A, B];
    editarFoto(original, "B", { principal: true });

    expect(original[0]?.principal).toBe(true);
    expect(original[1]?.principal).toBe(false);
  });
});

describe("excluirFoto (RN9, E11)", () => {
  it("remove a foto e devolve a removida (para apagar a chave do S3)", () => {
    const resultado = excluirFoto([A, B, C], "B");

    expect(resultado?.removida).toEqual(B);
    expect(resultado?.fotos.map((f) => f.fotoId)).toEqual(["A", "C"]);
  });

  it("excluir uma foto comum não muda a principal", () => {
    const resultado = excluirFoto([A, B, C], "C");

    expect(resultado?.fotos.find((f) => f.principal)?.fotoId).toBe("A");
  });

  it("excluir a principal promove a primeira da ORDEM, não da posição no array", () => {
    // Array fora de ordem de propósito: a menor `ordem` é a "C".
    const fotos = [foto("A", 10, true), foto("B", 30), foto("C", 20)];

    const resultado = excluirFoto(fotos, "A");

    expect(resultado?.fotos.filter((f) => f.principal).map((f) => f.fotoId)).toEqual(["C"]);
  });

  it("excluir a única foto deixa a galeria vazia", () => {
    const resultado = excluirFoto([A], "A");

    expect(resultado?.fotos).toEqual([]);
  });

  it("devolve undefined quando a foto não existe", () => {
    expect(excluirFoto([A], "X")).toBeUndefined();
  });

  it("não altera o array recebido", () => {
    const original = [A, B];
    excluirFoto(original, "A");

    expect(original).toHaveLength(2);
    expect(original[1]?.principal).toBe(false);
  });
});
