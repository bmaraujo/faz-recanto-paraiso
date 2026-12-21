import { describe, expect, it } from "vitest";

import type { Casa, Foto } from "../src/dominio/casas";
import type { ConfigPrecos, PeriodoPreco } from "../src/dominio/precos";
import {
  LIMITE_COMODIDADES_DESTAQUE,
  calcularDiariaMinima,
  ordenarCasasParaVitrine,
  projetarCasaDetalhe,
  projetarCasaResumo,
  urlPublicaDaFoto,
} from "../src/dominio/vitrine";

function foto(sobrescritas: Partial<Foto> = {}): Foto {
  return {
    fotoId: "01HQFOTO0000000000000001",
    chave: "midia/casas/01HQCASA/fachada.webp",
    largura: 1600,
    altura: 1067,
    bytes: 184_320,
    legenda: "Fachada",
    textoAlternativo: "Casa de madeira vista do lago",
    ordem: 10,
    principal: true,
    enviadaEm: "2026-10-11T18:04:00-03:00",
    ...sobrescritas,
  };
}

function casa(sobrescritas: Partial<Casa> = {}): Casa {
  return {
    casaId: "01HQCASA",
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
    comodidades: ["LAGO", "PISCINA", "CHURRASQUEIRA", "WIFI", "TV"],
    regras: "- Silêncio após as 22h",
    localizacao: {
      enderecoPublico: "Zona rural, Município X - UF",
      enderecoCompleto: "Estrada do Sítio, km 12, porteira azul",
      lat: -23.123456,
      lng: -46.654321,
      mapaEmbedUrl: "https://www.openstreetmap.org/export/embed.html?bbox=1,2,3,4",
      comoChegar: "Siga pela estrada.",
      distancias: [{ referencia: "Centro", km: 12 }],
    },
    fotos: [foto()],
    tokenIcal: "TOKEN-ICAL-SECRETO",
    publicacaoPendente: true,
    versao: 9,
    criadoEm: "2026-10-01T10:00:00-03:00",
    atualizadoEm: "2026-10-02T10:00:00-03:00",
    atualizadoPor: "01HQADMINSECRETO",
    ...sobrescritas,
  };
}

function periodo(sobrescritas: Partial<PeriodoPreco> = {}): PeriodoPreco {
  return {
    id: "id-interno-do-periodo",
    nome: "Réveillon",
    inicio: "2026-12-29",
    fim: "2027-01-02",
    diariaCentavos: 120_000,
    minNoites: 4,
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

const HORARIOS = { horarioCheckin: "14:00", horarioCheckout: "12:00" };
const HTML = { descricaoHtml: "<p>Texto <strong>em Markdown</strong>.</p>" };

describe("calcularDiariaMinima (UC-P01, RN3)", () => {
  it("4. base 500 e fim de semana 650 → 500", () => {
    expect(calcularDiariaMinima(PRECOS)).toBe(50_000);
  });

  it("5. temporada a 400 → 400", () => {
    const config = { ...PRECOS, temporadas: [periodo({ diariaCentavos: 40_000 })] };
    expect(calcularDiariaMinima(config)).toBe(40_000);
  });

  it("feriado mais barato que tudo também conta", () => {
    const config = { ...PRECOS, feriados: [periodo({ diariaCentavos: 30_000 })] };
    expect(calcularDiariaMinima(config)).toBe(30_000);
  });

  it("fim de semana mais barato que a base conta quando há dias de fim de semana", () => {
    expect(calcularDiariaMinima({ ...PRECOS, diariaFimDeSemanaCentavos: 45_000 })).toBe(45_000);
  });

  it("fim de semana NÃO conta quando nenhum dia é fim de semana (nunca é cobrada)", () => {
    const config = { ...PRECOS, diasFimDeSemana: [], diariaFimDeSemanaCentavos: 1_000 };
    expect(calcularDiariaMinima(config)).toBe(50_000);
  });

  it("não inclui taxa de limpeza nem hóspede extra", () => {
    const config = { ...PRECOS, taxaLimpezaCentavos: 1, valorHospedeExtraPorNoiteCentavos: 1 };
    expect(calcularDiariaMinima(config)).toBe(50_000);
  });
});

describe("ordenarCasasParaVitrine (UC-P01, RN2)", () => {
  it("ordena por `ordem` e desempata por nome, sem diferenciar acento nem caixa", () => {
    const casas = [
      { nome: "Sítio", ordem: 20 },
      { nome: "Casa do Lago", ordem: 10 },
      { nome: "Álamo", ordem: 10 },
      { nome: "casa da Serra", ordem: 10 },
    ];

    expect(ordenarCasasParaVitrine(casas).map((c) => c.nome)).toEqual([
      "Álamo",
      "casa da Serra",
      "Casa do Lago",
      "Sítio",
    ]);
  });

  it("não altera a lista original", () => {
    const casas = [{ nome: "B", ordem: 2 }, { nome: "A", ordem: 1 }];
    ordenarCasasParaVitrine(casas);
    expect(casas.map((c) => c.nome)).toEqual(["B", "A"]);
  });
});

describe("urlPublicaDaFoto", () => {
  it("é a chave do S3 com uma barra na frente (o CloudFront serve /midia/*)", () => {
    expect(urlPublicaDaFoto("midia/casas/01HQ/a.webp")).toBe("/midia/casas/01HQ/a.webp");
  });
});

describe("projetarCasaResumo (GET /api/casas)", () => {
  it("monta o card com os campos do contrato", () => {
    expect(projetarCasaResumo(casa(), PRECOS)).toEqual({
      casaId: "01HQCASA",
      slug: "casa-do-lago",
      nome: "Casa do Lago",
      resumo: "Casa de madeira à beira do lago.",
      capacidadeMaxima: 8,
      quartos: 3,
      banheiros: 2,
      diariaMinimaCentavos: 50_000,
      comodidadesDestaque: ["LAGO", "PISCINA", "CHURRASQUEIRA", "WIFI"],
      fotoPrincipal: {
        url: "/midia/casas/01HQCASA/fachada.webp",
        textoAlternativo: "Casa de madeira vista do lago",
        largura: 1600,
        altura: 1067,
      },
      destaque: true,
    });
  });

  it(`limita as comodidades de destaque a ${LIMITE_COMODIDADES_DESTAQUE}, na ordem do admin`, () => {
    const resumo = projetarCasaResumo(casa(), PRECOS);
    expect(resumo?.comodidadesDestaque).toHaveLength(LIMITE_COMODIDADES_DESTAQUE);
  });

  it("6. a foto principal vence, mesmo com `ordem` maior que a das outras", () => {
    const fotos = [
      foto({ chave: "midia/casas/01HQCASA/a.webp", principal: false, ordem: 10 }),
      foto({ chave: "midia/casas/01HQCASA/b.webp", principal: true, ordem: 30 }),
    ];
    expect(projetarCasaResumo(casa({ fotos }), PRECOS)?.fotoPrincipal.url).toBe(
      "/midia/casas/01HQCASA/b.webp",
    );
  });

  it("casa sem foto → undefined (a rota a omite em vez de quebrar a vitrine)", () => {
    expect(projetarCasaResumo(casa({ fotos: [] }), PRECOS)).toBeUndefined();
  });
});

describe("projetarCasaDetalhe (GET /api/casas/{slug})", () => {
  it("monta o detalhe com os campos do contrato", () => {
    const detalhe = projetarCasaDetalhe(
      casa(),
      { ...PRECOS, feriados: [periodo()] },
      HORARIOS,
      { ...HTML, regrasHtml: "<ul><li>Silêncio</li></ul>", comoChegarHtml: "<p>Siga.</p>" },
    );

    expect(detalhe).toMatchObject({
      casaId: "01HQCASA",
      slug: "casa-do-lago",
      descricaoHtml: HTML.descricaoHtml,
      regrasHtml: "<ul><li>Silêncio</li></ul>",
      camas: [{ tipo: "CASAL", quantidade: 2, ambiente: "Suíte" }],
      horarioCheckin: "14:00",
      horarioCheckout: "12:00",
      localizacao: {
        enderecoPublico: "Zona rural, Município X - UF",
        mapaEmbedUrl: "https://www.openstreetmap.org/export/embed.html?bbox=1,2,3,4",
        comoChegarHtml: "<p>Siga.</p>",
        distancias: [{ referencia: "Centro", km: 12 }],
      },
      precos: { diariaBaseCentavos: 50_000, taxaLimpezaCentavos: 25_000, maxNoites: 60 },
    });
  });

  it("12. NADA privado vaza: endereço exato, coordenadas, token, autor, status, versão", () => {
    const detalhe = projetarCasaDetalhe(casa(), PRECOS, HORARIOS, HTML);
    const resumo = projetarCasaResumo(casa(), PRECOS);
    const publico = JSON.stringify({ detalhe, resumo });

    for (const segredo of [
      "Estrada do Sítio", // enderecoCompleto (RN8)
      "porteira azul",
      "-23.123456", // lat
      "-46.654321", // lng
      "TOKEN-ICAL-SECRETO",
      "01HQADMINSECRETO", // atualizadoPor
      "enderecoCompleto",
      "tokenIcal",
      "publicacaoPendente",
      "atualizadoPor",
      "id-interno-do-periodo",
    ]) {
      expect(publico, segredo).not.toContain(segredo);
    }
    expect(Object.keys(detalhe ?? {})).not.toContain("status");
    expect(Object.keys(detalhe ?? {})).not.toContain("versao");
  });

  it("um campo novo na Casa continua privado (allowlist, não denylist)", () => {
    const comCampoNovo = { ...casa(), campoInternoFuturo: "valor-sensivel" } as Casa;

    const publico = JSON.stringify(projetarCasaDetalhe(comCampoNovo, PRECOS, HORARIOS, HTML));

    expect(publico).not.toContain("valor-sensivel");
  });

  it("feriados e temporadas viram `periodosEspeciais`, por data, sem id nem tipo", () => {
    const precos = {
      ...PRECOS,
      temporadas: [periodo({ id: "t1", nome: "Férias de julho", inicio: "2027-07-01", fim: "2027-07-31", diariaCentavos: 70_000, minNoites: 3 })],
      feriados: [periodo({ id: "f1" })],
    };

    const { periodosEspeciais } = projetarCasaDetalhe(casa(), precos, HORARIOS, HTML)!.precos;

    expect(periodosEspeciais).toEqual([
      { nome: "Réveillon", inicio: "2026-12-29", fim: "2027-01-02", diariaCentavos: 120_000, minNoites: 4 },
      { nome: "Férias de julho", inicio: "2027-07-01", fim: "2027-07-31", diariaCentavos: 70_000, minNoites: 3 },
    ]);
  });

  it("campos opcionais ausentes ficam fora do JSON (nunca `undefined` nem string vazia)", () => {
    const semOpcionais = casa({
      regras: undefined,
      localizacao: { enderecoPublico: "Zona rural" },
    });

    const detalhe = projetarCasaDetalhe(semOpcionais, PRECOS, HORARIOS, HTML)!;

    expect(detalhe).not.toHaveProperty("regrasHtml");
    expect(detalhe.localizacao).toEqual({ enderecoPublico: "Zona rural", distancias: [] });
  });

  it("a galeria começa pela foto principal e segue a ordem das demais", () => {
    const fotos = [
      foto({ chave: "midia/casas/01HQCASA/c.webp", principal: false, ordem: 30, legenda: "C" }),
      foto({ chave: "midia/casas/01HQCASA/a.webp", principal: true, ordem: 20, legenda: "A" }),
      foto({ chave: "midia/casas/01HQCASA/b.webp", principal: false, ordem: 10, legenda: "B" }),
    ];

    const legendas = projetarCasaDetalhe(casa({ fotos }), PRECOS, HORARIOS, HTML)!.fotos.map((f) => f.legenda);

    expect(legendas).toEqual(["A", "B", "C"]);
  });

  it("4. toda foto exposta traz texto alternativo e dimensões (RN4)", () => {
    for (const f of projetarCasaDetalhe(casa(), PRECOS, HORARIOS, HTML)!.fotos) {
      expect(f.textoAlternativo.length).toBeGreaterThan(0);
      expect(f.largura).toBeGreaterThan(0);
      expect(f.altura).toBeGreaterThan(0);
    }
  });

  it("casa sem foto → undefined", () => {
    expect(projetarCasaDetalhe(casa({ fotos: [] }), PRECOS, HORARIOS, HTML)).toBeUndefined();
  });
});
