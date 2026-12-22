import { COMODIDADES, TIPOS_CAMA } from "@recanto/shared";
import { describe, expect, it } from "vitest";

import { contar, descreverCama, listarDias, ROTULO_COMODIDADE } from "../src/lib/rotulos";
import { escolherParaHome, filtrarPorCapacidade } from "../src/lib/vitrine";
import { formatarAPartirDe, formatarCapacidade } from "../src/lib/formato";

describe("rótulos", () => {
  it("toda comodidade do shared tem rótulo", () => {
    for (const codigo of COMODIDADES) expect(ROTULO_COMODIDADE[codigo]).toBeTruthy();
  });

  it("concorda singular e plural", () => {
    expect(descreverCama("CASAL", 1)).toBe("1 cama de casal");
    expect(descreverCama("BELICHE", 2)).toBe("2 beliches");
    for (const tipo of TIPOS_CAMA) expect(descreverCama(tipo, 3)).toMatch(/^3 /);
    expect(contar(1, "quarto", "quartos")).toBe("1 quarto");
    expect(contar(3, "quarto", "quartos")).toBe("3 quartos");
  });

  it("lista dias em português", () => {
    expect(listarDias(["SEX", "SAB"])).toBe("sexta e sábado");
    expect(listarDias(["SEX", "SAB", "DOM"])).toBe("sexta, sábado e domingo");
    expect(listarDias(["SAB"])).toBe("sábado");
  });

  it("formata preço e capacidade", () => {
    expect(formatarAPartirDe(35_000).replace(/\s/g, " ")).toBe("A partir de R$ 350,00");
    expect(formatarCapacidade(1)).toBe("1 pessoa");
    expect(formatarCapacidade(8)).toBe("Até 8 pessoas");
  });
});

describe("vitrine", () => {
  const casa = (capacidadeMaxima: number, destaque: boolean) =>
    ({ capacidadeMaxima, destaque, casaId: String(capacidadeMaxima) }) as never;

  it("filtra por capacidade; 0 não filtra", () => {
    const casas = [casa(4, false), casa(8, false)];
    expect(filtrarPorCapacidade(casas, 0)).toHaveLength(2);
    expect(filtrarPorCapacidade(casas, 6)).toHaveLength(1);
    expect(filtrarPorCapacidade(casas, 20)).toHaveLength(0);
  });

  it("home mostra destaques, ou todas se nenhuma for destaque", () => {
    expect(escolherParaHome([casa(4, true), casa(8, false)])).toHaveLength(1);
    expect(escolherParaHome([casa(4, false), casa(8, false)])).toHaveLength(2);
  });
});
