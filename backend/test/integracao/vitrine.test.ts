/**
 * Teste de integração da vitrine pública (UC-P01): `GET /api/casas` e
 * `GET /api/casas/{slug}`, contra o DynamoDB Local
 * (docs/03-tecnico/14-estrategia-de-testes.md).
 *
 * Cobre o que o teste de unidade mocka: a leitura real por slug (`SLUG#` → `CASA#`),
 * a listagem pelo `GSI1`, o `BatchGetItem` de preços — inclusive acima do limite de
 * 100 chaves por chamada — e, sobretudo, que o que o admin cadastrou **de privado**
 * (endereço exato, coordenadas, token) não chega ao visitante.
 *
 * As casas são criadas pelas rotas reais do admin (criar, salvar preços, ativar), não
 * por `PutItem` direto: assim o teste exercita os mesmos itens que produção grava.
 * `exigirAdmin` continua mockado, como nos outros arquivos desta pasta.
 */
import { PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { ConfigPrecos } from "@recanto/shared";
import { ulid } from "ulid";
import type { Identidade } from "../../src/lib/auth";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Nome próprio: ver o mesmo comentário em test/integracao/disponibilidade.test.ts.
process.env.TABELA = "recanto-paraiso-test-vitrine";

const { exigirAdmin, criarVerificadorAdmin } = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: unknown, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
}));
vi.mock("../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));

import { handler as handlerAdmin } from "../../src/handlers/api-admin";
import { handler as handlerPublico } from "../../src/handlers/api-publica";
import {
  chavePrecos,
  clienteDynamoDB,
  documentoDb,
  nomeTabela,
  obterConfigPrecosDeCasas,
} from "../../src/lib/db";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const ADMIN: Identidade = { sub: "01HQADMINTESTE" };
const CABECALHOS_ADMIN = { authorization: "Bearer token-de-teste" };

const ENDERECO_EXATO = "Estrada do Sítio, km 12, porteira azul";
const SEGREDOS = [ENDERECO_EXATO, "porteira azul", "-23.123456", "-46.654321", "enderecoCompleto", "tokenIcal", "atualizadoPor"];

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

function fotoDe(casaId: string) {
  return {
    fotoId: ulid(),
    chave: `midia/casas/${casaId}/fachada.webp`,
    largura: 1600,
    altura: 1067,
    bytes: 184_320,
    legenda: "Fachada",
    textoAlternativo: "Casa de madeira vista do lago",
    ordem: 10,
    principal: true,
    enviadaEm: "2026-10-11T18:04:00-03:00",
  };
}

function admin(metodo: "POST" | "PUT", caminho: string, corpo: unknown) {
  return handlerAdmin(
    criarEvento(metodo, caminho, { headers: CABECALHOS_ADMIN, body: JSON.stringify(corpo) }),
  );
}

interface OpcoesCasa {
  nome: string;
  slug: string;
  ordem?: number;
  descricao?: string;
}

/** Cria a casa pelas rotas reais e a deixa `RASCUNHO`, com preços e foto, pronta para ativar. */
async function criarCasaPronta({ nome, slug, ordem = 10, descricao }: OpcoesCasa): Promise<string> {
  const resposta = await admin("POST", "/api/admin/casas", {
    nome,
    slug,
    resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
    descricao: descricao ?? "## Sobre a casa\n\nUma casa espaçosa, com varanda de frente para o **lago**.",
    status: "RASCUNHO",
    ordem,
    destaque: false,
    capacidadeMaxima: 8,
    hospedesInclusos: 6,
    quartos: 3,
    banheiros: 2,
    camas: [{ tipo: "CASAL", quantidade: 1, ambiente: "Suíte" }],
    comodidades: ["LAGO", "WIFI"],
    regras: "- Silêncio após as 22h",
    localizacao: {
      enderecoPublico: "Zona rural, Município X - UF",
      enderecoCompleto: ENDERECO_EXATO,
      lat: -23.123456,
      lng: -46.654321,
      comoChegar: "Siga pela estrada principal.",
    },
  });
  expect(resposta.statusCode).toBe(201);
  const casaId = (JSON.parse(resposta.body as string) as { casaId: string }).casaId;

  const precos = await admin("PUT", `/api/admin/casas/${casaId}/precos`, { ...PRECOS, versao: 0 });
  expect(precos.statusCode).toBe(200);

  // Foto direto no item: este arquivo testa a vitrine, não o fluxo de upload.
  await documentoDb.send(
    new UpdateCommand({
      TableName: TABELA,
      Key: { PK: `CASA#${casaId}`, SK: "META" },
      UpdateExpression: "SET fotos = :fotos",
      ExpressionAttributeValues: { ":fotos": [fotoDe(casaId)] },
    }),
  );
  return casaId;
}

async function mudarStatus(casaId: string, status: "ATIVA" | "INATIVA"): Promise<void> {
  const resposta = await admin("POST", `/api/admin/casas/${casaId}/status`, { status });
  expect(resposta.statusCode).toBe(200);
}

function listarVitrine() {
  return handlerPublico(criarEvento("GET", "/api/casas"));
}

function detalhe(slug: string) {
  return handlerPublico(criarEvento("GET", `/api/casas/${slug}`));
}

async function nomesNaVitrine(): Promise<string[]> {
  const corpo = JSON.parse((await listarVitrine()).body as string) as { casas: Array<{ nome: string }> };
  return corpo.casas.map((casa) => casa.nome);
}

describe("vitrine pública (integração, UC-P01)", () => {
  beforeAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
    await criarTabela(clienteDynamoDB, TABELA);
  });

  afterAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
  });

  beforeEach(() => {
    exigirAdmin.mockReset();
    exigirAdmin.mockResolvedValue(ADMIN);
    // Só `Date`: ver o mesmo comentário em test/integracao/cotacao.test.ts.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-17T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("vitrine vazia: 200 com lista vazia", async () => {
    const resposta = await listarVitrine();

    expect(resposta.statusCode).toBe(200);
    expect(JSON.parse(resposta.body as string)).toEqual({ casas: [] });
  });

  it("2/3. RASCUNHO não aparece na lista e o detalhe é 404", async () => {
    await criarCasaPronta({ nome: "Casa Rascunho", slug: "casa-rascunho" });

    expect(await nomesNaVitrine()).not.toContain("Casa Rascunho");
    expect((await detalhe("casa-rascunho")).statusCode).toBe(404);
  });

  it("casa ativada aparece na lista e no detalhe, com HTML renderizado", async () => {
    const casaId = await criarCasaPronta({ nome: "Casa do Lago", slug: "casa-do-lago" });
    await mudarStatus(casaId, "ATIVA");

    const lista = JSON.parse((await listarVitrine()).body as string);
    const item = lista.casas.find((c: { slug: string }) => c.slug === "casa-do-lago");
    expect(item).toMatchObject({
      casaId,
      nome: "Casa do Lago",
      diariaMinimaCentavos: 50_000,
      fotoPrincipal: { url: `/midia/casas/${casaId}/fachada.webp`, largura: 1600 },
    });

    const resposta = await detalhe("casa-do-lago");
    expect(resposta.statusCode).toBe(200);
    expect(resposta.headers?.["cache-control"]).toBe("public, max-age=300");
    const corpo = JSON.parse(resposta.body as string);
    expect(corpo.descricaoHtml).toContain("<h2>Sobre a casa</h2>");
    expect(corpo.descricaoHtml).toContain("<strong>lago</strong>");
    expect(corpo.regrasHtml).toContain("<li>Silêncio após as 22h</li>");
    expect(corpo.localizacao).toMatchObject({
      enderecoPublico: "Zona rural, Município X - UF",
      comoChegarHtml: "<p>Siga pela estrada principal.</p>",
    });
    expect(corpo.precos.diariaBaseCentavos).toBe(50_000);
    expect(corpo.horarioCheckin).toBe("14:00");
  });

  it("12. o que o admin guardou de privado NÃO chega ao visitante (RN7, RN8)", async () => {
    const casaId = await criarCasaPronta({ nome: "Casa Privacidade", slug: "casa-privacidade" });
    await mudarStatus(casaId, "ATIVA");

    const [lista, ficha] = await Promise.all([listarVitrine(), detalhe("casa-privacidade")]);

    for (const corpo of [lista.body as string, ficha.body as string]) {
      for (const segredo of SEGREDOS) expect(corpo, segredo).not.toContain(segredo);
    }
  });

  it("1. 3 casas ativas e 1 inativa: só as 3 na listagem, na ordem de `ordem` e nome", async () => {
    const [sitio, lago, alamo, escondida] = await Promise.all([
      criarCasaPronta({ nome: "Sítio Ordem", slug: "sitio-ordem", ordem: 920 }),
      criarCasaPronta({ nome: "Lago Ordem", slug: "lago-ordem", ordem: 910 }),
      criarCasaPronta({ nome: "Álamo Ordem", slug: "alamo-ordem", ordem: 910 }),
      criarCasaPronta({ nome: "Escondida Ordem", slug: "escondida-ordem", ordem: 900 }),
    ]);
    for (const id of [sitio, lago, alamo, escondida]) await mudarStatus(id, "ATIVA");
    await mudarStatus(escondida, "INATIVA");

    const nomes = (await nomesNaVitrine()).filter((nome) => nome.endsWith("Ordem"));

    expect(nomes).toEqual(["Álamo Ordem", "Lago Ordem", "Sítio Ordem"]);
  });

  it("3. casa INATIVA: some da lista e o detalhe vira 404 idêntico ao de slug inexistente", async () => {
    const casaId = await criarCasaPronta({ nome: "Casa Inativa", slug: "casa-inativa" });
    await mudarStatus(casaId, "ATIVA");
    expect((await detalhe("casa-inativa")).statusCode).toBe(200);

    await mudarStatus(casaId, "INATIVA");

    const inativa = await detalhe("casa-inativa");
    const inexistente = await detalhe("casa-que-nunca-existiu");
    expect(await nomesNaVitrine()).not.toContain("Casa Inativa");
    expect(inativa.statusCode).toBe(404);
    expect(inativa.body).toBe(inexistente.body);
  });

  it("o `diariaMinimaCentavos` acompanha uma temporada mais barata salva depois (RN3)", async () => {
    const casaId = await criarCasaPronta({ nome: "Casa Temporada", slug: "casa-temporada" });
    await mudarStatus(casaId, "ATIVA");
    const salvo = await admin("PUT", `/api/admin/casas/${casaId}/precos`, {
      ...PRECOS,
      temporadas: [
        { id: "baixa", nome: "Baixa temporada", inicio: "2027-05-01", fim: "2027-05-31", diariaCentavos: 40_000, minNoites: 2 },
      ],
      versao: 1,
    });
    expect(salvo.statusCode).toBe(200);

    const lista = JSON.parse((await listarVitrine()).body as string);
    const item = lista.casas.find((c: { slug: string }) => c.slug === "casa-temporada");

    expect(item.diariaMinimaCentavos).toBe(40_000);
  });

  it("7. slug com maiúscula, espaço ou tamanho absurdo → 404", async () => {
    for (const slug of ["Casa-Do-Lago", "casa%20do%20lago", "a".repeat(300)]) {
      expect((await detalhe(slug)).statusCode, slug).toBe(404);
    }
  });
});

describe("obterConfigPrecosDeCasas (integração, BatchGetItem)", () => {
  beforeAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
    await criarTabela(clienteDynamoDB, TABELA);
  });

  afterAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
  });

  /** Id fictício e ordenável — só o `PK` importa para o `BatchGetItem`. */
  const idDe = (n: number) => `01HQBATCH${String(n).padStart(17, "0")}`;

  async function gravarPrecos(casaId: string, item: Record<string, unknown>) {
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chavePrecos(casaId), ...item } }));
  }

  it("lista vazia → mapa vazio, sem chamar o banco", async () => {
    expect((await obterConfigPrecosDeCasas([])).size).toBe(0);
  });

  it("lê 105 casas de uma vez, passando do limite de 100 chaves por chamada", async () => {
    const ids = Array.from({ length: 105 }, (_, n) => idDe(n));
    await Promise.all(ids.map((id, n) => gravarPrecos(id, { ...PRECOS, diariaBaseCentavos: 10_000 + n })));

    const mapa = await obterConfigPrecosDeCasas(ids);

    expect(mapa.size).toBe(105);
    expect(mapa.get(idDe(0))?.diariaBaseCentavos).toBe(10_000);
    expect(mapa.get(idDe(104))?.diariaBaseCentavos).toBe(10_104); // do segundo lote
  });

  it("casa sem item de preços, ou com item inválido, fica de fora sem derrubar as outras", async () => {
    await gravarPrecos(idDe(200), { ...PRECOS });
    await gravarPrecos(idDe(201), { diariaBaseCentavos: "quinhentos" }); // forma inválida
    // `idDe(202)` nunca gravado.

    const mapa = await obterConfigPrecosDeCasas([idDe(200), idDe(201), idDe(202)]);

    expect([...mapa.keys()]).toEqual([idDe(200)]);
  });

  it("não devolve os metadados de controle (versao, atualizadoPor) — só a configuração", async () => {
    await gravarPrecos(idDe(300), { ...PRECOS, versao: 4, atualizadoPor: "01HQADMIN", atualizadoEm: "2026-10-17T09:00:00-03:00" });

    expect((await obterConfigPrecosDeCasas([idDe(300)])).get(idDe(300))).toEqual(PRECOS);
  });
});
