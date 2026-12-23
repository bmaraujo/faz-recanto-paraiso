// @vitest-environment happy-dom
/**
 * Dois comportamentos pedidos na revisão do PR da home:
 *  - o rodapé só promete WhatsApp quando há número (UC-P07, A4);
 *  - o primeiro card só tem prioridade de imagem fora da home (o hero é o LCP ali).
 */
import type { CasaPublicaResumo } from "@recanto/shared";
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContatoDoRodape } from "../src/components/publico/ContatoDoRodape";
import { ListaCasas } from "../src/components/publico/ListaCasas";
import { reiniciarCacheDaConfig } from "../src/lib/api";

let raiz: HTMLElement;
const texto = () => raiz.textContent ?? "";

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status });
}

beforeEach(() => {
  reiniciarCacheDaConfig();
  raiz = document.createElement("div");
  document.body.append(raiz);
});

afterEach(() => {
  render(null, raiz);
  raiz.remove();
  vi.unstubAllGlobals();
});

describe("contato do rodapé", () => {
  it("com número configurado, mostra o link do WhatsApp", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resposta({ whatsapp: "+5535999999999", emailContato: "contato@exemplo.com.br" })));
    render(h(ContatoDoRodape, {}), raiz);

    await vi.waitFor(() => expect(texto()).toContain("fale com o proprietário"));
    const link = raiz.querySelector("a") as HTMLAnchorElement;
    expect(link.href).toMatch(/^https:\/\/wa\.me\/5535999999999\?text=/);
    expect(link.rel).toContain("noopener");
    expect((raiz.querySelectorAll("a")[1] as HTMLAnchorElement).getAttribute("href")).toBe("mailto:contato@exemplo.com.br");
  });

  it("só com e-mail, mostra o e-mail e nenhum link de WhatsApp", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resposta({ whatsapp: "", emailContato: "contato@exemplo.com.br" })));
    render(h(ContatoDoRodape, {}), raiz);

    await vi.waitFor(() => expect(texto()).toContain("contato@exemplo.com.br"));
    expect(raiz.querySelectorAll("a")).toHaveLength(1);
  });

  it("e-mail malformado vindo da API não vira link", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resposta({ whatsapp: "", emailContato: 'x" onclick="y' })));
    render(h(ContatoDoRodape, {}), raiz);

    await new Promise((resolver) => setTimeout(resolver, 50));
    expect(texto()).toBe("");
  });

  it.each([["número vazio", resposta({ whatsapp: "", emailContato: "" })], ["configuração fora do ar", resposta({}, 500)]])(
    "%s: não promete um canal que não existe",
    async (_nome, retorno) => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(retorno));
      render(h(ContatoDoRodape, {}), raiz);

      await new Promise((resolver) => setTimeout(resolver, 50));
      expect(texto()).toBe("");
    },
  );
});

describe("prioridade da imagem do primeiro card", () => {
  const casa = (indice: number): CasaPublicaResumo =>
    ({
      casaId: `casa-${String(indice)}`,
      slug: `casa-${String(indice)}`,
      nome: `Casa ${String(indice)}`,
      resumo: "x",
      capacidadeMaxima: 4,
      quartos: 1,
      banheiros: 1,
      diariaMinimaCentavos: 10_000,
      comodidadesDestaque: [],
      destaque: true,
      fotoPrincipal: { url: `/f${String(indice)}.webp`, textoAlternativo: "foto", largura: 1200, altura: 800 },
    }) as CasaPublicaResumo;

  async function imagens(props: { apenasDestaque?: boolean }): Promise<HTMLImageElement[]> {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resposta({ casas: [casa(1), casa(2)] })));
    render(h(ListaCasas, props), raiz);
    await vi.waitFor(() => expect(raiz.querySelectorAll("img").length).toBe(2));
    return [...raiz.querySelectorAll("img")];
  }

  it("em /casas a primeira imagem é o LCP: eager e prioridade alta", async () => {
    const [primeira, segunda] = await imagens({ comFiltro: true } as never);
    expect(primeira?.getAttribute("fetchpriority")).toBe("high");
    expect(primeira?.getAttribute("loading")).toBe("eager");
    expect(segunda?.getAttribute("loading")).toBe("lazy");
  });

  it("na home nenhum card disputa banda com a foto do hero", async () => {
    const todas = await imagens({ apenasDestaque: true });
    for (const imagem of todas) {
      expect(imagem.getAttribute("loading")).toBe("lazy");
      expect(imagem.getAttribute("fetchpriority")).not.toBe("high");
    }
  });
});
