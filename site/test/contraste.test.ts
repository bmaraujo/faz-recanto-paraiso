import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8");

function cor(nome: string): string {
  const achado = new RegExp(`--${nome}:\\s*(#[0-9a-f]{6})`, "i").exec(css)?.[1];
  if (achado === undefined) throw new Error(`token ausente: ${nome}`);
  return achado;
}

function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [claro, escuro] = [luminancia(a), luminancia(b)].sort((x, y) => y - x) as [number, number];
  return (claro + 0.05) / (escuro + 0.05);
}

describe("contraste mínimo de 4,5:1 (WCAG AA)", () => {
  it.each([
    ["cor-texto", "cor-fundo"],
    ["cor-texto", "cor-superficie"],
    ["cor-texto-suave", "cor-fundo"],
    ["cor-texto-suave", "cor-superficie"],
    ["cor-sobre-primaria", "cor-primaria"],
    ["cor-sobre-acento", "cor-acento"],
    ["cor-primaria", "cor-fundo"],
    ["cor-primaria", "cor-superficie"],
    ["cor-erro", "cor-superficie"],
    ["cor-ocupado", "cor-superficie"], // dia ocupado: texto sobre a parte clara da hachura
    ["cor-ocupado", "cor-borda"], // ...e sobre a parte escura
    ["cor-texto", "cor-intervalo"], // dias entre a entrada e a saída
    ["cor-sobre-escuro", "cor-primaria-escura"], // rodapé e faixa de chamada
    ["cor-foco-sobre-escuro", "cor-primaria-escura"], // anel de foco nas seções escuras (mínimo real: 3:1)
    ["cor-sobre-primaria", "cor-primaria-escura"], // título da faixa de chamada
    ["cor-primaria", "cor-destaque-suave"], // texto verde sobre seções alternadas
    ["cor-texto", "cor-destaque-suave"],
    ["cor-texto-suave", "cor-destaque-suave"],
    ["cor-primaria-escura", "cor-selo-ativa-fundo"], // selo "Ativa" do backoffice
    ["cor-texto-suave", "cor-selo-rascunho-fundo"], // selo "Rascunho"
    ["cor-erro", "cor-selo-inativa-fundo"], // selo "Inativa"
  ])("%s sobre %s", (frente, fundo) => {
    expect(contraste(cor(frente), cor(fundo))).toBeGreaterThanOrEqual(4.5);
  });
});
