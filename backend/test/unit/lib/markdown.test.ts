import { describe, expect, it } from "vitest";

import { renderizarMarkdownSeguro, sanitizarHtml } from "../../../src/lib/markdown";

/** Tags que executam ou carregam coisa de fora — nenhuma pode existir na saída. */
const TAG_PERIGOSA = /<\s*(script|iframe|img|svg|style|object|embed|form|input|link|meta|base)\b/i;
/** Atributo de evento dentro de uma tag **real** (texto escapado `&lt;..&gt;` não conta). */
const HANDLER_EM_TAG = /<[^>]*\son\w+\s*=/i;

/** Valores de todo `href="..."` real da saída. */
function hrefsDe(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*\shref\s*=\s*"([^"]*)"/gi)].map((m) => m[1] as string);
}

function exigirSeguro(html: string): void {
  expect(html).not.toMatch(TAG_PERIGOSA);
  expect(html).not.toMatch(HANDLER_EM_TAG);
  expect(html).not.toMatch(/\sstyle\s*=/i);
  for (const href of hrefsDe(html)) {
    expect(href, `href perigoso: ${href}`).toMatch(/^(https?:|mailto:|tel:)/i);
  }
}

describe("renderizarMarkdownSeguro — o que deve funcionar", () => {
  it("converte o Markdown comum do admin em HTML", () => {
    const html = renderizarMarkdownSeguro(
      "## Sobre a casa\n\nTexto com **negrito** e _itálico_.\n\n- um\n- dois\n\n1. a\n2. b",
    );

    expect(html).toContain("<h2>Sobre a casa</h2>");
    expect(html).toContain("<strong>negrito</strong>");
    expect(html).toContain("<em>itálico</em>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<ol>");
  });

  it("link externo ganha rel=noopener noreferrer e abre em outra aba", () => {
    const html = renderizarMarkdownSeguro("[mapa](https://www.openstreetmap.org/x)");

    expect(hrefsDe(html)).toEqual(["https://www.openstreetmap.org/x"]);
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
  });

  it("aceita mailto: e tel:", () => {
    const html = renderizarMarkdownSeguro("[e-mail](mailto:a@b.com) [fone](tel:+5511999990000)");

    expect(hrefsDe(html)).toEqual(["mailto:a@b.com", "tel:+5511999990000"]);
  });

  it("não altera aspas nem hífens (sem typographer)", () => {
    expect(renderizarMarkdownSeguro('Ele disse "oi" -- e saiu.')).toBe(
      '<p>Ele disse "oi" -- e saiu.</p>',
    );
  });

  it("texto vazio vira string vazia", () => {
    expect(renderizarMarkdownSeguro("")).toBe("");
  });
});

describe("renderizarMarkdownSeguro — fluxo completo contra XSS", () => {
  it.each([
    ["<script> cru", "<script>alert(1)</script>"],
    ["<img> com onerror", '<img src=x onerror="alert(1)">'],
    ["<iframe>", '<iframe src="https://evil.com"></iframe>'],
    ["<svg> com onload", '<svg onload="alert(1)"></svg>'],
    ["<style>", "<style>body{display:none}</style>"],
    ["handler dentro de tag permitida", '<p onclick="alert(1)">oi</p>'],
    ["HTML ofuscado", "<scr<script>ipt>alert(1)</scr</script>ipt>"],
    ["javascript:", "[clique](javascript:alert(1))"],
    ["JaVaScRiPt: com caixa mista", "[clique](JaVaScRiPt:alert(1))"],
    ["javascript: codificado", "[clique](&#106;avascript:alert(1))"],
    ["data:", "[clique](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)"],
    ["vbscript:", "[clique](vbscript:msgbox(1))"],
    ["URL protocol-relative", "[clique](//evil.com/x)"],
    ["imagem em Markdown", "![x](https://evil.com/pixel.png)"],
  ])("%s", (_nome, entrada) => {
    exigirSeguro(renderizarMarkdownSeguro(entrada));
  });

  it("HTML cru aparece como texto, não como tag", () => {
    const html = renderizarMarkdownSeguro("<b>oi</b>");

    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>");
  });

  it("imagem em Markdown não deixa rastro (imagens só vêm das fotos da casa)", () => {
    expect(renderizarMarkdownSeguro("![x](https://evil.com/pixel.png)")).not.toContain("<img");
  });

  it("h1 e h5/h6 não passam como tag (a página já tem o seu h1), mas o texto fica", () => {
    const html = renderizarMarkdownSeguro("# Título\n\n##### Pequeno");

    expect(html).not.toMatch(/<h[156]/);
    expect(html).toContain("Título");
    expect(html).toContain("Pequeno");
  });
});

// A camada 2 isolada: HTML hostil direto, como se o `markdown-it` tivesse deixado passar.
describe("sanitizarHtml — a segunda camada, sozinha", () => {
  it.each([
    ["<script>", "<p>oi</p><script>alert(1)</script>"],
    ["<img onerror>", '<img src="x" onerror="alert(1)">'],
    ["<iframe>", '<iframe src="https://evil.com"></iframe>'],
    ["<svg onload>", '<svg onload="alert(1)"><circle/></svg>'],
    ["<style>", "<style>*{display:none}</style><p>x</p>"],
    ["onclick em tag permitida", '<p onclick="alert(1)">oi</p>'],
    ["style em tag permitida", '<p style="position:fixed;top:0">oi</p>'],
    ["href javascript:", '<a href="javascript:alert(1)">x</a>'],
    ["href JaVaScRiPt:", '<a href="JaVaScRiPt:alert(1)">x</a>'],
    ["href com espaço antes do esquema", '<a href=" javascript:alert(1)">x</a>'],
    ["href com tab dentro do esquema", '<a href="java\tscript:alert(1)">x</a>'],
    ["href data:", '<a href="data:text/html;base64,PHNjcmlwdD4=">x</a>'],
    ["href vbscript:", '<a href="vbscript:msgbox(1)">x</a>'],
    ["href protocol-relative", '<a href="//evil.com">x</a>'],
    ["<form>", '<form action="https://evil.com"><input name="senha"></form>'],
    ["<base>", '<base href="https://evil.com/">'],
  ])("%s", (_nome, entrada) => {
    exigirSeguro(sanitizarHtml(entrada));
  });

  it("mantém o texto de dentro de uma tag removida", () => {
    expect(sanitizarHtml("<div><p>fica</p></div>")).toBe("<p>fica</p>");
  });

  it("link legítimo sobrevive e ganha rel/target", () => {
    const html = sanitizarHtml('<a href="https://ok.com" onclick="x()">ok</a>');

    expect(hrefsDe(html)).toEqual(["https://ok.com"]);
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("onclick");
  });
});
