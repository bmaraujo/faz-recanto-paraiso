/**
 * Garante o que a documentação promete: o build de produção não contém os dados
 * de exemplo e a página de detalhe existe. Roda o build de verdade, em pasta temporária.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MARCADOR_DE_EXEMPLO } from "../src/data/exemplo/mock";

const RAIZ_DO_SITE = new URL("..", import.meta.url).pathname;
let saida = "";

function arquivos(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome);
    return statSync(caminho).isDirectory() ? arquivos(caminho) : [caminho];
  });
}

beforeAll(() => {
  saida = mkdtempSync(join(tmpdir(), "site-build-"));
  const ambiente = { ...process.env };
  delete ambiente.PUBLIC_API_MOCK;
  execFileSync("npx", ["astro", "build", "--outDir", saida], { cwd: RAIZ_DO_SITE, env: ambiente, stdio: "pipe" });
}, 120_000);

afterAll(() => rmSync(saida, { recursive: true, force: true }));

describe("build de produção", () => {
  it("gera as páginas esperadas", () => {
    for (const pagina of ["index.html", "casas/index.html", "detalhe-da-casa/index.html", "404.html"]) {
      expect(existsSync(join(saida, pagina)), pagina).toBe(true);
    }
  });

  it("não contém os dados de exemplo", () => {
    const comMock = arquivos(saida).filter((arquivo) => readFileSync(arquivo, "utf8").includes(MARCADOR_DE_EXEMPLO));
    expect(comMock).toEqual([]);
  });

  it("a foto do hero tem alt, dimensões, preload e todos os arquivos do srcset existem", () => {
    const html = readFileSync(join(saida, "index.html"), "utf8");
    const cabecalho = html.slice(0, html.indexOf("</head>"));

    expect(cabecalho.match(/rel="preload"[^>]*as="image"/g) ?? []).toHaveLength(2);
    expect(html).toMatch(/<img[^>]*alt="[^"]{20,}"[^>]*>/);
    expect(html).toMatch(/<img[^>]*width="1200"[^>]*height="900"/);

    const arquivos = new Set(html.match(/\/img\/entrada-[a-z]+-\d+\.webp/g));
    expect(arquivos.size).toBe(8); // 2 recortes x 4 larguras
    for (const arquivo of arquivos) expect(existsSync(join(saida, arquivo)), arquivo).toBe(true);
  });

  it("mantém o espaço entre elementos inline escritos em linhas separadas", () => {
    // Sem `compressHTML: true`, os dois links do hero saem colados.
    const html = readFileSync(join(saida, "index.html"), "utf8");
    expect(html).toMatch(/>Ver as casas<\/a>\s+<a /);
  });

  it("não chama serviços de terceiros", () => {
    const html = readFileSync(join(saida, "index.html"), "utf8");
    expect(html).not.toMatch(/(src|href)="https?:\/\//);
  });
});
