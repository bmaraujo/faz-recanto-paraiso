/** Rascunho local do formulário de casa (UC-A02, A4 e E8): guarda, restaura e nunca guarda o endereço exato. */
import { describe, expect, it } from "vitest";

import { formularioVazio, type FormularioCasa } from "../src/lib/admin/formularioCasa";
import { apagarRascunho, CHAVE_DA_CASA_NOVA, lerRascunho, salvarRascunho } from "../src/lib/admin/rascunhoLocal";

function armazenamentoFalso(inicial: Record<string, string> = {}) {
  const dados = new Map(Object.entries(inicial));
  return {
    dados,
    getItem: (chave: string) => dados.get(chave) ?? null,
    setItem: (chave: string, valor: string) => void dados.set(chave, valor),
    removeItem: (chave: string) => void dados.delete(chave),
  };
}

const formulario = (): FormularioCasa => ({
  ...formularioVazio(),
  nome: "Casa do Lago",
  comodidades: ["LAGO", "WIFI"],
  camas: [{ tipo: "REDE", quantidade: "2", ambiente: "Varanda" }],
  distancias: [{ referencia: "Centro", km: "12" }],
  destaque: true,
});

describe("rascunho local", () => {
  it("guarda e devolve o que foi digitado", () => {
    const armazenamento = armazenamentoFalso();
    salvarRascunho(armazenamento, "01ABC", formulario(), 4, new Date("2026-10-11T21:00:00Z"));

    const lido = lerRascunho(armazenamento, "01ABC");
    expect(lido?.formulario).toEqual(formulario());
    expect(lido?.versaoBase).toBe(4);
    expect(lido?.salvoEm).toBe("2026-10-11T21:00:00.000Z");
  });

  it("cada casa tem o seu rascunho, e a casa nova também", () => {
    const armazenamento = armazenamentoFalso();
    salvarRascunho(armazenamento, "01ABC", { ...formulario(), nome: "Uma" }, 1);
    salvarRascunho(armazenamento, CHAVE_DA_CASA_NOVA, { ...formulario(), nome: "Outra" }, undefined);
    expect(lerRascunho(armazenamento, "01ABC")?.formulario.nome).toBe("Uma");
    expect(lerRascunho(armazenamento, CHAVE_DA_CASA_NOVA)?.formulario.nome).toBe("Outra");
    expect(lerRascunho(armazenamento, CHAVE_DA_CASA_NOVA)?.versaoBase).toBeUndefined();
  });

  it("o endereço exato da fazenda nunca vai para o disco", () => {
    const armazenamento = armazenamentoFalso();
    salvarRascunho(armazenamento, "01ABC", { ...formulario(), enderecoCompleto: "Estrada Y, km 12, Sítio Z" }, 1);

    expect([...armazenamento.dados.values()].join()).not.toContain("Estrada Y");
    expect(lerRascunho(armazenamento, "01ABC")?.formulario.enderecoCompleto).toBe("");
  });

  it("e mesmo que alguém o ponha no JSON, não é restaurado", () => {
    const adulterado = JSON.stringify({ formulario: { ...formulario(), enderecoCompleto: "Estrada Y" }, versaoBase: 1, salvoEm: "" });
    const armazenamento = armazenamentoFalso({ "recanto.admin.rascunho.01ABC": adulterado });
    expect(lerRascunho(armazenamento, "01ABC")?.formulario.enderecoCompleto).toBe("");
  });

  it("apagar remove só aquela casa", () => {
    const armazenamento = armazenamentoFalso();
    salvarRascunho(armazenamento, "01ABC", formulario(), 1);
    salvarRascunho(armazenamento, "01DEF", formulario(), 1);
    apagarRascunho(armazenamento, "01ABC");
    expect(lerRascunho(armazenamento, "01ABC")).toBeUndefined();
    expect(lerRascunho(armazenamento, "01DEF")).toBeDefined();
  });

  describe("dado que não é confiável (outra versão do site, edição manual)", () => {
    it.each(["não é json", "[]", "null", '"texto"', '{"formulario": 5}', "{}"])("%s não quebra: não há rascunho", (bruto) => {
      expect(lerRascunho(armazenamentoFalso({ "recanto.admin.rascunho.x": bruto }), "x")).toBeUndefined();
    });

    it("campo com tipo errado volta ao vazio; o resto é aproveitado", () => {
      const bruto = JSON.stringify({
        formulario: { nome: "Casa do Lago", ordem: 5, destaque: "sim", comodidades: ["LAGO", "PISCINA_AQUECIDA", 7], camas: [{ tipo: "CAMA_VOADORA", quantidade: "1", ambiente: "x" }, { tipo: "REDE", quantidade: "1", ambiente: "Varanda" }, "lixo"] },
        versaoBase: "um",
      });
      const lido = lerRascunho(armazenamentoFalso({ "recanto.admin.rascunho.x": bruto }), "x");
      expect(lido?.formulario.nome).toBe("Casa do Lago");
      expect(lido?.formulario.ordem).toBe(formularioVazio().ordem);
      expect(lido?.formulario.destaque).toBe(false);
      expect(lido?.formulario.comodidades).toEqual(["LAGO"]);
      expect(lido?.formulario.camas).toEqual([{ tipo: "REDE", quantidade: "1", ambiente: "Varanda" }]);
      expect(lido?.versaoBase).toBeUndefined();
    });
  });

  it("armazenamento cheio ou bloqueado não atrapalha quem está digitando", () => {
    const quebrado = {
      getItem: () => {
        throw new Error("bloqueado");
      },
      setItem: () => {
        throw new Error("cheio");
      },
      removeItem: () => {
        throw new Error("bloqueado");
      },
    };
    expect(() => salvarRascunho(quebrado, "x", formulario(), 1)).not.toThrow();
    expect(lerRascunho(quebrado, "x")).toBeUndefined();
    expect(() => apagarRascunho(quebrado, "x")).not.toThrow();
  });
});
