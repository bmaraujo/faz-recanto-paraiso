/**
 * `GET /api/casas` e `GET /api/casas/{slug}` (UC-P01), com o banco mockado.
 * `projetarCasa*` e `renderizarMarkdownSeguro` NÃO são mockados: o que importa é a
 * rota entregar a resposta real e, acima de tudo, não vazar nada privado.
 */
import type { Casa, ConfigGeral, ConfigPrecos, Foto } from "@recanto/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { criarEvento } from "../../evento-teste";

const {
  listarCasasAtivas,
  obterCasaPorSlug,
  obterConfigPrecos,
  obterConfigPrecosDeCasas,
  obterConfigGeral,
  obterStatusCasa,
} = vi.hoisted(() => ({
    obterStatusCasa: vi.fn<(casaId: string) => Promise<string | undefined>>(),
    listarCasasAtivas: vi.fn<() => Promise<Casa[]>>(),
    obterCasaPorSlug: vi.fn<(slug: string) => Promise<Casa | undefined>>(),
    obterConfigPrecos: vi.fn<(casaId: string) => Promise<ConfigPrecos | undefined>>(),
    obterConfigPrecosDeCasas: vi.fn<(casaIds: string[]) => Promise<Map<string, ConfigPrecos>>>(),
    obterConfigGeral: vi.fn<() => Promise<ConfigGeral>>(),
  }));

vi.mock("../../../src/lib/db", () => ({
  obterStatusCasa,
  listarCasasAtivas,
  obterCasaPorSlug,
  obterConfigPrecos,
  obterConfigPrecosDeCasas,
  obterConfigGeral,
}));

import { handler } from "../../../src/handlers/api-publica";

const FOTO: Foto = {
  fotoId: "01HQFOTO0000000000000001",
  chave: "midia/casas/01HQCASA0000000000000001/fachada.webp",
  largura: 1600,
  altura: 1067,
  bytes: 184_320,
  legenda: "Fachada",
  textoAlternativo: "Casa de madeira vista do lago",
  ordem: 10,
  principal: true,
  enviadaEm: "2026-10-11T18:04:00-03:00",
};

function casa(sobrescritas: Partial<Casa> = {}): Casa {
  return {
    casaId: "01HQCASA0000000000000001",
    slug: "casa-do-lago",
    nome: "Casa do Lago",
    status: "ATIVA",
    ordem: 10,
    destaque: true,
    resumo: "Casa de madeira à beira do lago.",
    descricao: "## Sobre\n\nTexto **em Markdown**.",
    capacidadeMaxima: 8,
    hospedesInclusos: 6,
    quartos: 3,
    banheiros: 2,
    camas: [{ tipo: "CASAL", quantidade: 2, ambiente: "Suíte" }],
    comodidades: ["LAGO", "PISCINA"],
    regras: "- Silêncio após as 22h",
    localizacao: {
      enderecoPublico: "Zona rural, Município X - UF",
      enderecoCompleto: "Estrada do Sítio, km 12, porteira azul",
      lat: -23.123456,
      lng: -46.654321,
      comoChegar: "Siga pela [estrada](https://exemplo.com/mapa).",
    },
    fotos: [FOTO],
    tokenIcal: "TOKEN-ICAL-SECRETO",
    publicacaoPendente: true,
    versao: 9,
    criadoEm: "2026-10-01T10:00:00-03:00",
    atualizadoEm: "2026-10-02T10:00:00-03:00",
    atualizadoPor: "01HQADMINSECRETO",
    ...sobrescritas,
  };
}

const PRECOS: ConfigPrecos = {
  diariaBaseCentavos: 50_000,
  diariaFimDeSemanaCentavos: 65_000,
  diasFimDeSemana: ["SEX", "SAB"],
  temporadas: [],
  feriados: [],
  minNoitesPadrao: 2,
  maxNoites: 60,
  taxaLimpezaCentavos: 25_000,
  hospedesInclusos: 6,
  capacidadeMaxima: 8,
  valorHospedeExtraPorNoiteCentavos: 5_000,
};

const CONFIG_GERAL = { horarioCheckin: "14:00", horarioCheckout: "12:00" } as ConfigGeral;

const SEGREDOS = [
  "Estrada do Sítio",
  "porteira azul",
  "-23.123456",
  "-46.654321",
  "TOKEN-ICAL-SECRETO",
  "01HQADMINSECRETO",
  "enderecoCompleto",
  "tokenIcal",
  "atualizadoPor",
];

function precosPara(...casas: Casa[]): Map<string, ConfigPrecos> {
  return new Map(casas.map((c) => [c.casaId, PRECOS]));
}

beforeEach(() => {
  listarCasasAtivas.mockReset();
  obterCasaPorSlug.mockReset();
  obterConfigPrecos.mockReset();
  obterConfigPrecosDeCasas.mockReset();
  obterConfigGeral.mockReset();
  obterStatusCasa.mockReset();
  obterStatusCasa.mockResolvedValue(undefined);
  listarCasasAtivas.mockResolvedValue([]);
  obterCasaPorSlug.mockResolvedValue(casa());
  obterConfigPrecos.mockResolvedValue(PRECOS);
  obterConfigPrecosDeCasas.mockResolvedValue(new Map());
  obterConfigGeral.mockResolvedValue(CONFIG_GERAL);
});

describe("GET /api/casas (UC-P01)", () => {
  it("1. lista as casas ativas com os campos do card, e cache de 300 s", async () => {
    const lago = casa();
    listarCasasAtivas.mockResolvedValue([lago]);
    obterConfigPrecosDeCasas.mockResolvedValue(precosPara(lago));

    const resposta = await handler(criarEvento("GET", "/api/casas"));

    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers?.["cache-control"]).toBe("public, max-age=300");
    expect(JSON.parse(resposta.body as string)).toEqual({
      casas: [
        {
          casaId: lago.casaId,
          slug: "casa-do-lago",
          nome: "Casa do Lago",
          resumo: "Casa de madeira à beira do lago.",
          capacidadeMaxima: 8,
          quartos: 3,
          banheiros: 2,
          diariaMinimaCentavos: 50_000,
          comodidadesDestaque: ["LAGO", "PISCINA"],
          fotoPrincipal: {
            url: "/midia/casas/01HQCASA0000000000000001/fachada.webp",
            textoAlternativo: "Casa de madeira vista do lago",
            largura: 1600,
            altura: 1067,
          },
          destaque: true,
        },
      ],
    });
  });

  it("sem nenhuma casa ativa responde 200 com lista vazia", async () => {
    const resposta = await handler(criarEvento("GET", "/api/casas"));

    expect(resposta.statusCode).toBe(200);
    expect(JSON.parse(resposta.body as string)).toEqual({ casas: [] });
  });

  it("RN2: ordena por `ordem` e desempata por nome", async () => {
    const a = casa({ casaId: "01HQCASA000000000000000A", nome: "Sítio", ordem: 20 });
    const b = casa({ casaId: "01HQCASA000000000000000B", nome: "Casa do Lago", ordem: 10 });
    const c = casa({ casaId: "01HQCASA000000000000000C", nome: "Álamo", ordem: 10 });
    listarCasasAtivas.mockResolvedValue([a, b, c]);
    obterConfigPrecosDeCasas.mockResolvedValue(precosPara(a, b, c));

    const corpo = JSON.parse((await handler(criarEvento("GET", "/api/casas"))).body as string);

    expect(corpo.casas.map((x: { nome: string }) => x.nome)).toEqual(["Álamo", "Casa do Lago", "Sítio"]);
  });

  it("lê os preços de todas as casas numa chamada só (sem N+1)", async () => {
    const [a, b] = [casa({ casaId: "01HQCASA000000000000000A" }), casa({ casaId: "01HQCASA000000000000000B" })];
    listarCasasAtivas.mockResolvedValue([a, b]);
    obterConfigPrecosDeCasas.mockResolvedValue(precosPara(a, b));

    await handler(criarEvento("GET", "/api/casas"));

    expect(obterConfigPrecosDeCasas).toHaveBeenCalledTimes(1);
    expect(obterConfigPrecosDeCasas).toHaveBeenCalledWith([a.casaId, b.casaId]);
    expect(obterConfigPrecos).not.toHaveBeenCalled();
  });

  it("casa sem preços ou sem foto é omitida, sem derrubar as outras", async () => {
    const boa = casa({ casaId: "01HQCASA000000000000000A", nome: "Boa" });
    const semPrecos = casa({ casaId: "01HQCASA000000000000000B", nome: "Sem preços" });
    const semFoto = casa({ casaId: "01HQCASA000000000000000C", nome: "Sem foto", fotos: [] });
    listarCasasAtivas.mockResolvedValue([boa, semPrecos, semFoto]);
    obterConfigPrecosDeCasas.mockResolvedValue(precosPara(boa, semFoto)); // `semPrecos` ausente

    const corpo = JSON.parse((await handler(criarEvento("GET", "/api/casas"))).body as string);

    expect(corpo.casas.map((x: { nome: string }) => x.nome)).toEqual(["Boa"]);
  });

  it("12. nada privado na listagem (RN7, RN8)", async () => {
    const lago = casa();
    listarCasasAtivas.mockResolvedValue([lago]);
    obterConfigPrecosDeCasas.mockResolvedValue(precosPara(lago));

    const corpo = (await handler(criarEvento("GET", "/api/casas"))).body as string;

    for (const segredo of SEGREDOS) expect(corpo, segredo).not.toContain(segredo);
  });
});

describe("GET /api/casas/{slug} (UC-P01)", () => {
  it("devolve o detalhe com HTML já renderizado, e cache de 300 s", async () => {
    const resposta = await handler(criarEvento("GET", "/api/casas/casa-do-lago"));

    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers?.["cache-control"]).toBe("public, max-age=300");
    const corpo = JSON.parse(resposta.body as string);
    expect(corpo).toMatchObject({
      slug: "casa-do-lago",
      nome: "Casa do Lago",
      horarioCheckin: "14:00",
      horarioCheckout: "12:00",
      precos: { diariaBaseCentavos: 50_000 },
    });
    // Markdown nunca sai cru: só o HTML sanitizado.
    expect(corpo.descricaoHtml).toContain("<h2>Sobre</h2>");
    expect(corpo.descricaoHtml).toContain("<strong>em Markdown</strong>");
    expect(corpo.regrasHtml).toContain("<li>Silêncio após as 22h</li>");
    expect(corpo.localizacao.comoChegarHtml).toContain('rel="noopener noreferrer"');
    expect(corpo).not.toHaveProperty("descricao");
    expect(corpo).not.toHaveProperty("regras");
  });

  it("12. NADA privado vaza no detalhe: endereço exato, coordenadas, token, autor", async () => {
    const corpo = (await handler(criarEvento("GET", "/api/casas/casa-do-lago"))).body as string;

    for (const segredo of SEGREDOS) expect(corpo, segredo).not.toContain(segredo);
  });

  it("2. slug inexistente → 404", async () => {
    obterCasaPorSlug.mockResolvedValue(undefined);

    const resposta = await handler(criarEvento("GET", "/api/casas/nao-existe"));

    expect(resposta.statusCode).toBe(404);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "NAO_ENCONTRADO" });
  });

  it.each(["INATIVA", "RASCUNHO"] as const)(
    "3. casa %s → 404 idêntico ao de slug inexistente (não revela que existe)",
    async (status) => {
      obterCasaPorSlug.mockResolvedValue(undefined);
      const inexistente = await handler(criarEvento("GET", "/api/casas/nao-existe"));
      obterCasaPorSlug.mockResolvedValue(casa({ status }));

      const fora = await handler(criarEvento("GET", "/api/casas/casa-do-lago"));

      expect(fora.statusCode).toBe(404);
      expect(fora.body).toBe(inexistente.body);
      expect(fora.headers).toEqual(inexistente.headers);
    },
  );

  it.each(["Casa-Do-Lago", "casa_do_lago", "casa do lago", "-casa", "../admin", "a".repeat(200)])(
    "slug fora do formato (%s) → 404 sem ir ao banco",
    async (slug) => {
      const resposta = await handler(criarEvento("GET", `/api/casas/${slug}`));

      expect(resposta.statusCode).toBe(404);
      expect(obterCasaPorSlug).not.toHaveBeenCalled();
    },
  );

  it("casa ativa sem preços ou sem foto → 404 (dado inconsistente não vira 500)", async () => {
    obterConfigPrecos.mockResolvedValue(undefined);
    expect((await handler(criarEvento("GET", "/api/casas/casa-do-lago"))).statusCode).toBe(404);

    obterConfigPrecos.mockResolvedValue(PRECOS);
    obterCasaPorSlug.mockResolvedValue(casa({ fotos: [] }));
    expect((await handler(criarEvento("GET", "/api/casas/casa-do-lago"))).statusCode).toBe(404);
  });

  it("11. HTML hostil no Markdown do admin não chega executável ao visitante", async () => {
    obterCasaPorSlug.mockResolvedValue(
      casa({
        descricao: '<script>alert(1)</script> [x](javascript:alert(2)) <img src=x onerror="alert(3)">',
        regras: '<iframe src="https://evil.com"></iframe>',
      }),
    );

    const corpo = (await handler(criarEvento("GET", "/api/casas/casa-do-lago"))).body as string;

    expect(corpo).not.toMatch(/<(script|iframe|img)/i);
    expect(corpo).not.toMatch(/<[^>]*\son\w+\s*=/i);
    expect(corpo).not.toMatch(/href\s*=\s*"javascript:/i);
  });

  it("não confunde com a rota de disponibilidade (mesmo prefixo)", async () => {
    const resposta = await handler(criarEvento("GET", "/api/casas/casa-do-lago/disponibilidade"));

    // Quem atende é a rota de disponibilidade (que valida os parâmetros e pergunta
    // o status por `casaId`), nunca o detalhe por slug.
    expect(obterCasaPorSlug).not.toHaveBeenCalled();
    expect(resposta.statusCode).toBe(400);
  });
});
