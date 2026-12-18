/**
 * Teste de integração de `GET`/`PUT .../precos` e `POST .../precos/validar`
 * (UC-A04), contra o DynamoDB Local (docs/03-tecnico/14-estrategia-de-testes.md).
 *
 * Cobre o que o teste de unidade mocka: a transação de `lib/db.ts#salvarPrecos`
 * (preços + snapshot do histórico + `publicacaoPendente` da casa, tudo ou nada),
 * o controle otimista de versão **sob concorrência real**, a poda do histórico em
 * cinco versões (RN14) e a limpeza na exclusão da casa.
 *
 * `exigirAdmin` continua mockado, como nos outros arquivos desta pasta.
 */
import { GetCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { Identidade } from "../../src/lib/auth";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Nome próprio: ver o mesmo comentário em test/integracao/disponibilidade.test.ts.
process.env.TABELA = "recanto-paraiso-test-admin-precos";

const { exigirAdmin, criarVerificadorAdmin } = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: unknown, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
}));
vi.mock("../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));

import { handler } from "../../src/handlers/api-admin";
import {
  LIMITE_HISTORICO_PRECOS,
  clienteDynamoDB,
  documentoDb,
  nomeTabela,
  obterConfigPrecos,
} from "../../src/lib/db";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const ADMIN: Identidade = { sub: "01HQADMINTESTE" };
const CABECALHOS = { authorization: "Bearer token-de-teste" };

const CASA_VALIDA = {
  nome: "Casa do Lago",
  slug: "casa-do-lago",
  resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
  descricao:
    "## Sobre a casa\n\nUma casa de madeira espaçosa, com varanda de frente para o lago.",
  status: "RASCUNHO",
  ordem: 10,
  destaque: false,
  capacidadeMaxima: 8,
  hospedesInclusos: 6,
  quartos: 3,
  banheiros: 2,
  camas: [{ tipo: "CASAL", quantidade: 1, ambiente: "Suíte" }],
  comodidades: ["LAGO", "WIFI"],
  localizacao: { enderecoPublico: "Zona rural, Município X - UF" },
};

const PRECOS_VALIDOS = {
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

const FOTO_PRINCIPAL = {
  fotoId: "01HQ9999999999999999999999",
  chave: "midia/casas/fachada.webp",
  largura: 1600,
  altura: 1067,
  bytes: 184_320,
  legenda: "Fachada",
  textoAlternativo: "Casa de madeira vista do lago",
  ordem: 10,
  principal: true,
  enviadaEm: "2026-10-11T18:04:00-03:00",
};

let contadorSlug = 0;

/** Cada teste cria a própria casa (slug único): nada depende da ordem dos testes. */
async function criarCasa(): Promise<string> {
  contadorSlug += 1;
  const resposta = await handler(
    criarEvento("POST", "/api/admin/casas", {
      headers: CABECALHOS,
      body: JSON.stringify({ ...CASA_VALIDA, slug: `casa-de-teste-${contadorSlug}` }),
    }),
  );
  expect(resposta.statusCode).toBe(201);
  return (JSON.parse(resposta.body as string) as { casaId: string }).casaId;
}

function obterPrecos(casaId: string) {
  return handler(criarEvento("GET", `/api/admin/casas/${casaId}/precos`, { headers: CABECALHOS }));
}

function salvarPrecos(casaId: string, corpo: unknown) {
  return handler(
    criarEvento("PUT", `/api/admin/casas/${casaId}/precos`, {
      headers: CABECALHOS,
      body: JSON.stringify(corpo),
    }),
  );
}

function validarPrecos(casaId: string, corpo: unknown) {
  return handler(
    criarEvento("POST", `/api/admin/casas/${casaId}/precos/validar`, {
      headers: CABECALHOS,
      body: JSON.stringify(corpo),
    }),
  );
}

/** Lê um item cru da tabela, para conferir o que de fato foi persistido. */
async function lerItem(casaId: string, sk: string) {
  const resultado = await documentoDb.send(
    new GetCommand({ TableName: TABELA, Key: { PK: `CASA#${casaId}`, SK: sk } }),
  );
  return resultado.Item;
}

async function listarHistorico(casaId: string): Promise<string[]> {
  const resultado = await documentoDb.send(
    new QueryCommand({
      TableName: TABELA,
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefixo)",
      ExpressionAttributeValues: { ":pk": `CASA#${casaId}`, ":prefixo": "PRECOS#V#" },
    }),
  );
  return (resultado.Items ?? []).map((item) => item.SK as string);
}

describe("preços de uma casa (integração, UC-A04)", () => {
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

  it("casa recém-criada: GET devolve o padrão zerado, versao 0 e valido false", async () => {
    const casaId = await criarCasa();

    const corpo = JSON.parse((await obterPrecos(casaId)).body as string);

    expect(corpo).toMatchObject({ versao: 0, valido: false, diariaBaseCentavos: 0 });
  });

  it("1º salvamento: grava versao 1, marca publicacaoPendente e não cria histórico", async () => {
    const casaId = await criarCasa();
    const casaAntes = await lerItem(casaId, "META");

    const resposta = await salvarPrecos(casaId, { ...PRECOS_VALIDOS, versao: 0 });

    expect(resposta.statusCode).toBe(200);
    expect(await lerItem(casaId, "PRECOS")).toMatchObject({
      ...PRECOS_VALIDOS,
      versao: 1,
      atualizadoPor: ADMIN.sub,
    });
    const casaDepois = await lerItem(casaId, "META");
    expect(casaDepois?.publicacaoPendente).toBe(true);
    // A versão da casa é a do `PUT /casas`: mexer nela geraria falso CONFLITO_VERSAO.
    expect(casaDepois?.versao).toBe(casaAntes?.versao);
    // O "anterior" era o padrão zerado de criarCasa — não é dado do admin.
    expect(await listarHistorico(casaId)).toEqual([]);
  });

  it("2º salvamento: o snapshot da versão anterior vai para o histórico (RN14)", async () => {
    const casaId = await criarCasa();
    await salvarPrecos(casaId, { ...PRECOS_VALIDOS, versao: 0 });

    const resposta = await salvarPrecos(casaId, { ...PRECOS_VALIDOS, diariaBaseCentavos: 60_000, versao: 1 });

    expect(resposta.statusCode).toBe(200);
    expect(JSON.parse(resposta.body as string).precos.versao).toBe(2);
    expect(await lerItem(casaId, "PRECOS#V#000001")).toMatchObject({
      diariaBaseCentavos: 50_000, // o valor de ANTES da edição
      versao: 1,
    });
    expect(await lerItem(casaId, "PRECOS")).toMatchObject({ diariaBaseCentavos: 60_000, versao: 2 });
  });

  it("23. todo valor persistido é inteiro (nenhum float no item do banco)", async () => {
    const casaId = await criarCasa();
    await salvarPrecos(casaId, { ...PRECOS_VALIDOS, versao: 0 });

    const item = await lerItem(casaId, "PRECOS");

    for (const campo of [
      "diariaBaseCentavos",
      "diariaFimDeSemanaCentavos",
      "taxaLimpezaCentavos",
      "valorHospedeExtraPorNoiteCentavos",
    ]) {
      expect(Number.isInteger(item?.[campo]), campo).toBe(true);
    }
  });

  it("21. versao antiga → 409 e nada muda", async () => {
    const casaId = await criarCasa();
    await salvarPrecos(casaId, { ...PRECOS_VALIDOS, versao: 0 });

    const resposta = await salvarPrecos(casaId, { ...PRECOS_VALIDOS, diariaBaseCentavos: 99_000, versao: 0 });

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "CONFLITO_VERSAO" });
    expect(await lerItem(casaId, "PRECOS")).toMatchObject({ diariaBaseCentavos: 50_000, versao: 1 });
  });

  it("duas abas salvando a mesma versão ao mesmo tempo: exatamente uma vence", async () => {
    const casaId = await criarCasa();
    await salvarPrecos(casaId, { ...PRECOS_VALIDOS, versao: 0 });

    const [a, b] = await Promise.all([
      salvarPrecos(casaId, { ...PRECOS_VALIDOS, diariaBaseCentavos: 61_000, versao: 1 }),
      salvarPrecos(casaId, { ...PRECOS_VALIDOS, diariaBaseCentavos: 62_000, versao: 1 }),
    ]);

    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect(await lerItem(casaId, "PRECOS")).toMatchObject({ versao: 2 });
    // O perdedor não deixou histórico nem pendência pela metade: só a versão 1.
    expect(await listarHistorico(casaId)).toEqual(["PRECOS#V#000001"]);
  });

  it("o histórico guarda só as 5 versões mais recentes (RN14)", async () => {
    const casaId = await criarCasa();
    const salvamentos = LIMITE_HISTORICO_PRECOS + 3;

    for (let versao = 0; versao < salvamentos; versao += 1) {
      const resposta = await salvarPrecos(casaId, {
        ...PRECOS_VALIDOS,
        diariaBaseCentavos: 50_000 + versao * 100,
        versao,
      });
      expect(resposta.statusCode).toBe(200);
    }

    // 8 salvamentos → versao 8; históricos possíveis são 1..7; ficam 3..7.
    const historico = await listarHistorico(casaId);
    expect(historico).toEqual(["PRECOS#V#000003", "PRECOS#V#000004", "PRECOS#V#000005", "PRECOS#V#000006", "PRECOS#V#000007"]);
    expect(historico).toHaveLength(LIMITE_HISTORICO_PRECOS);
  });

  it("a cotação pública não enxerga os metadados de controle, só a configuração", async () => {
    const casaId = await criarCasa();
    await salvarPrecos(casaId, { ...PRECOS_VALIDOS, versao: 0 });

    expect(await obterConfigPrecos(casaId)).toEqual(PRECOS_VALIDOS);
  });

  it("16/22. casa só ativa depois de ter preços válidos salvos", async () => {
    const casaId = await criarCasa();
    // Foto principal direto no item: este arquivo testa preços, não o fluxo de upload.
    await documentoDb.send(
      new UpdateCommand({
        TableName: TABELA,
        Key: { PK: `CASA#${casaId}`, SK: "META" },
        UpdateExpression: "SET fotos = :fotos",
        ExpressionAttributeValues: { ":fotos": [FOTO_PRINCIPAL] },
      }),
    );
    const ativar = () =>
      handler(
        criarEvento("POST", `/api/admin/casas/${casaId}/status`, {
          headers: CABECALHOS,
          body: JSON.stringify({ status: "ATIVA" }),
        }),
      );

    const antes = await ativar();
    expect(antes.statusCode).toBe(422);
    expect(JSON.parse(antes.body as string).detalhes.faltando).toContain("precos");

    await salvarPrecos(casaId, { ...PRECOS_VALIDOS, versao: 0 });

    expect((await ativar()).statusCode).toBe(200);
  });

  it("POST /validar simula a configuração não salva e não grava nada", async () => {
    const casaId = await criarCasa();

    const resposta = await validarPrecos(casaId, {
      ...PRECOS_VALIDOS,
      // Sex 05/03/2027 a seg 08/03: 650 + 650 + 500 de diárias + 250 de limpeza.
      simulacao: { checkin: "2027-03-05", checkout: "2027-03-08", hospedes: 6 },
    });

    expect(resposta.statusCode).toBe(200);
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      valido: true,
      cotacao: { totalCentavos: 205_000 },
    });
    // O item de preços segue intocado, no padrão zerado de criarCasa.
    expect(await lerItem(casaId, "PRECOS")).not.toHaveProperty("versao");
  });

  it("excluir a casa apaga também o histórico de preços", async () => {
    const casaId = await criarCasa();
    await salvarPrecos(casaId, { ...PRECOS_VALIDOS, versao: 0 });
    await salvarPrecos(casaId, { ...PRECOS_VALIDOS, diariaBaseCentavos: 55_000, versao: 1 });
    expect(await listarHistorico(casaId)).toHaveLength(1);

    const resposta = await handler(
      criarEvento("DELETE", `/api/admin/casas/${casaId}`, { headers: CABECALHOS }),
    );

    expect(resposta.statusCode).toBe(200);
    expect(await listarHistorico(casaId)).toEqual([]);
    expect(await lerItem(casaId, "PRECOS")).toBeUndefined();
  });

  it("GET e PUT de casa inexistente → 404", async () => {
    const inexistente = "01HQNAOEXISTE0000000000000";

    expect((await obterPrecos(inexistente)).statusCode).toBe(404);
    expect((await salvarPrecos(inexistente, { ...PRECOS_VALIDOS, versao: 0 })).statusCode).toBe(404);
  });
});
