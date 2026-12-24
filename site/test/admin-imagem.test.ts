/** Preparo da foto no navegador (UC-A03): validação, tamanho, fallback de formato e limite de 3 MB. */
import { describe, expect, it, vi } from "vitest";

import {
  calcularTamanho,
  ErroDeImagem,
  mensagemDoErroDeImagem,
  prepararImagem,
  TAMANHO_MAXIMO_ENVIADO_BYTES,
  validarArquivoDeImagem,
  type ImagemDecodificada,
  type MotorDeImagem,
  type TipoEnviado,
} from "../src/lib/admin/imagem";

const MB = 1024 * 1024;

describe("validarArquivoDeImagem", () => {
  it.each(["image/jpeg", "image/png", "image/webp"])("aceita %s", (type) => {
    expect(validarArquivoDeImagem({ type, size: 1000 })).toEqual({ ok: true });
  });

  it.each(["image/svg+xml", "application/pdf", "text/html", "image/gif", ""])("E1: recusa %j antes de qualquer envio", (type) => {
    const resultado = validarArquivoDeImagem({ type, size: 1000 });
    expect(resultado.ok).toBe(false);
  });

  it("E2: acima de 20 MB é recusada; exatamente 20 MB passa", () => {
    expect(validarArquivoDeImagem({ type: "image/jpeg", size: 20 * MB + 1 })).toEqual({
      ok: false,
      mensagem: "Esta imagem é muito grande. Tente outra.",
    });
    expect(validarArquivoDeImagem({ type: "image/jpeg", size: 20 * MB }).ok).toBe(true);
  });
});

describe("calcularTamanho (RN4)", () => {
  it.each([
    [4000, 3000, 1600, 1200],
    [3000, 4000, 1200, 1600], // retrato
    [1600, 1600, 1600, 1600],
    [800, 600, 800, 600], // nunca amplia
    [1, 1, 1, 1],
    [10000, 1, 1600, 1], // proporção extrema não zera o lado menor
  ])("%d×%d → %d×%d", (l, a, esperadaL, esperadaA) => {
    expect(calcularTamanho(l, a)).toEqual({ largura: esperadaL, altura: esperadaA });
  });
});

function motorFalso(opcoes: {
  largura?: number;
  altura?: number;
  falhaAoDecodificar?: boolean;
  /** Quanto cada tipo/qualidade devolve: `undefined` = o navegador não sabe esse tipo. */
  resposta?: (tipo: TipoEnviado, qualidade: number) => { tipo: string; bytes: number } | undefined;
}) {
  const liberar = vi.fn();
  const codificar = vi.fn<MotorDeImagem["codificar"]>(async (_i, _l, _a, tipo, qualidade) => {
    const r = (opcoes.resposta ?? ((t) => ({ tipo: t, bytes: 200_000 })))(tipo, qualidade);
    return r === undefined ? undefined : new Blob([new Uint8Array(r.bytes)], { type: r.tipo });
  });
  const motor: MotorDeImagem = {
    decodificar: async () => {
      if (opcoes.falhaAoDecodificar === true) throw new Error("não é imagem");
      return { largura: opcoes.largura ?? 4000, altura: opcoes.altura ?? 3000, liberar } satisfies ImagemDecodificada;
    },
    codificar,
  };
  return { motor, liberar, codificar };
}

describe("prepararImagem", () => {
  it("caso normal: reduz para 1600 de lado e converte para WebP (qualidade 0,82)", async () => {
    const { motor, codificar } = motorFalso({});
    const pronta = await prepararImagem(new Blob(["x"]), motor);

    expect(pronta).toMatchObject({ contentType: "image/webp", largura: 1600, altura: 1200 });
    expect(codificar).toHaveBeenCalledTimes(1);
    expect(codificar.mock.calls[0]?.slice(1)).toEqual([1600, 1200, "image/webp", 0.82]);
  });

  it("E12: navegador que não sabe WebP (devolve PNG) cai para JPEG 0,85", async () => {
    const { motor, codificar } = motorFalso({ resposta: (tipo) => ({ tipo: tipo === "image/webp" ? "image/png" : tipo, bytes: 300_000 }) });
    const pronta = await prepararImagem(new Blob(["x"]), motor);
    expect(pronta.contentType).toBe("image/jpeg");
    expect(codificar.mock.calls.map((c) => c[3])).toEqual(["image/webp", "image/jpeg"]);
    expect(codificar.mock.calls[1]?.[4]).toBe(0.85);
  });

  it("E3: passou de 3 MB, tenta de novo com qualidade menor", async () => {
    const { motor, codificar } = motorFalso({
      resposta: (tipo, qualidade) => ({ tipo, bytes: qualidade > 0.7 ? TAMANHO_MAXIMO_ENVIADO_BYTES + 1 : 500_000 }),
    });
    const pronta = await prepararImagem(new Blob(["x"]), motor);
    expect(pronta.blob.size).toBe(500_000);
    expect(codificar.mock.calls.at(-1)?.[4]).toBe(0.65);
  });

  it("E3: ainda grande depois da segunda tentativa: recusa em vez de enviar o que o S3 vai rejeitar", async () => {
    const { motor } = motorFalso({ resposta: (tipo) => ({ tipo, bytes: TAMANHO_MAXIMO_ENVIADO_BYTES + 1 }) });
    await expect(prepararImagem(new Blob(["x"]), motor)).rejects.toMatchObject({ tipo: "GRANDE_DEMAIS" });
  });

  it("exatamente 3 MB ainda passa", async () => {
    const { motor } = motorFalso({ resposta: (tipo) => ({ tipo, bytes: TAMANHO_MAXIMO_ENVIADO_BYTES }) });
    await expect(prepararImagem(new Blob(["x"]), motor)).resolves.toBeDefined();
  });

  it("arquivo que não decodifica vira ILEGIVEL", async () => {
    const { motor } = motorFalso({ falhaAoDecodificar: true });
    const erro = await prepararImagem(new Blob(["x"]), motor).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroDeImagem);
    expect((erro as ErroDeImagem).tipo).toBe("ILEGIVEL");
  });

  it("libera a memória da imagem sempre: com sucesso e com falha", async () => {
    const ok = motorFalso({});
    await prepararImagem(new Blob(["x"]), ok.motor);
    expect(ok.liberar).toHaveBeenCalledTimes(1);

    const falha = motorFalso({ resposta: (tipo) => ({ tipo, bytes: 4 * MB }) });
    await prepararImagem(new Blob(["x"]), falha.motor).catch(() => undefined);
    expect(falha.liberar).toHaveBeenCalledTimes(1);
  });

  it("nenhum tipo de codificação disponível: falha limpa", async () => {
    const { motor } = motorFalso({ resposta: () => undefined });
    await expect(prepararImagem(new Blob(["x"]), motor)).rejects.toMatchObject({ tipo: "ILEGIVEL" });
  });
});

describe("mensagemDoErroDeImagem", () => {
  it("diz o que fazer em cada caso", () => {
    expect(mensagemDoErroDeImagem(new ErroDeImagem("ILEGIVEL"))).toContain("Não conseguimos abrir");
    expect(mensagemDoErroDeImagem(new ErroDeImagem("GRANDE_DEMAIS"))).toContain("Não conseguimos processar");
    expect(mensagemDoErroDeImagem(new Error("x"))).toContain("Tente outra");
  });
});
