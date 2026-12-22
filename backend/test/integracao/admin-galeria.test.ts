/**
 * Teste de integração das rotas de gestão da galeria (UC-A03): reordenar,
 * editar e excluir fotos, contra o DynamoDB Local.
 *
 * O que só o banco de verdade prova: a condição de versão de `substituirFotos`
 * (duas abas editando a mesma galeria) e que a escrita persiste o array
 * inteiro, `versao` e `publicacaoPendente`. S3 e JWT seguem mockados, pelas
 * mesmas razões de `admin-fotos.test.ts`.
 */
import type { Foto } from "@recanto/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Identidade } from "../../src/lib/auth";

process.env.TABELA = "recanto-paraiso-test-admin-galeria";
process.env.BUCKET = "recanto-paraiso-test-bucket";

const { exigirAdmin, criarVerificadorAdmin } = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: unknown, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
}));
vi.mock("../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));

const { apagarObjeto } = vi.hoisted(() => ({
  apagarObjeto: vi.fn<(chave: string) => Promise<void>>(),
}));
vi.mock("../../src/lib/s3", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../../src/lib/s3")>();
  return { ...original, apagarObjeto };
});

import { handler } from "../../src/handlers/api-admin";
import { clienteDynamoDB, documentoDb, nomeTabela, substituirFotos } from "../../src/lib/db";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const ADMIN: Identidade = { sub: "01HQADMINTESTE" };

const CASA_VALIDA = {
  nome: "Casa do Lago",
  slug: "casa-do-lago-galeria",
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

const CABECALHOS = { authorization: "Bearer token-de-teste" };

function idFoto(n: number): string {
  return `01HQFT${String(n).padStart(20, "0")}`;
}

function fotoDeTeste(casaId: string, n: number, ordem: number, principal = false): Foto {
  return {
    fotoId: idFoto(n),
    chave: `midia/casas/${casaId}/${idFoto(n)}-a3f9c1.webp`,
    largura: 1600,
    altura: 1067,
    bytes: 100_000,
    legenda: `Legenda ${n}`,
    textoAlternativo: `Alt ${n}`,
    ordem,
    principal,
    enviadaEm: "2026-10-11T18:04:00-03:00",
  };
}

async function criarCasaComTresFotos(slug: string): Promise<{ casaId: string; fotos: Foto[] }> {
  const resposta = await handler(
    criarEvento("POST", "/api/admin/casas", {
      headers: CABECALHOS,
      body: JSON.stringify({ ...CASA_VALIDA, slug }),
    }),
  );
  const { casaId } = JSON.parse(resposta.body as string) as { casaId: string };

  const fotos = [fotoDeTeste(casaId, 1, 10, true), fotoDeTeste(casaId, 2, 20), fotoDeTeste(casaId, 3, 30)];
  const { UpdateCommand } = await import("@aws-sdk/lib-dynamodb");
  await documentoDb.send(
    new UpdateCommand({
      TableName: TABELA,
      Key: { PK: `CASA#${casaId}`, SK: "META" },
      UpdateExpression: "SET fotos = :fotos, publicacaoPendente = :falso",
      ExpressionAttributeValues: { ":fotos": fotos, ":falso": false },
    }),
  );
  return { casaId, fotos };
}

async function obterItemCasa(casaId: string) {
  const { GetCommand } = await import("@aws-sdk/lib-dynamodb");
  const resultado = await documentoDb.send(
    new GetCommand({ TableName: TABELA, Key: { PK: `CASA#${casaId}`, SK: "META" } }),
  );
  return resultado.Item as { fotos: Foto[]; versao: number; publicacaoPendente: boolean };
}

function chamar(metodo: string, caminho: string, corpo?: unknown) {
  return handler(
    criarEvento(metodo, caminho, {
      headers: CABECALHOS,
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    }),
  );
}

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
  apagarObjeto.mockReset();
  apagarObjeto.mockResolvedValue(undefined);
});

describe("PUT .../fotos/ordem (integração)", () => {
  it("persiste a nova ordem de verdade, incrementa a versão e marca publicacaoPendente", async () => {
    const { casaId } = await criarCasaComTresFotos("galeria-ordem");
    const antes = await obterItemCasa(casaId);

    const resposta = await chamar("PUT", `/api/admin/casas/${casaId}/fotos/ordem`, {
      ordem: [idFoto(3), idFoto(2), idFoto(1)],
    });

    expect(resposta.statusCode).toBe(200);
    const depois = await obterItemCasa(casaId);
    expect(depois.fotos.map((f) => [f.fotoId, f.ordem])).toEqual([
      [idFoto(3), 10],
      [idFoto(2), 20],
      [idFoto(1), 30],
    ]);
    expect(depois.versao).toBe(antes.versao + 1);
    expect(depois.publicacaoPendente).toBe(true);
  });

  it("lista incompleta é recusada e nada muda no banco", async () => {
    const { casaId } = await criarCasaComTresFotos("galeria-ordem-incompleta");
    const antes = await obterItemCasa(casaId);

    const resposta = await chamar("PUT", `/api/admin/casas/${casaId}/fotos/ordem`, {
      ordem: [idFoto(1)],
    });

    expect(resposta.statusCode).toBe(400);
    expect(await obterItemCasa(casaId)).toEqual(antes);
  });
});

describe("PUT .../fotos/{fotoId} (integração)", () => {
  it("RN7: marcar a terceira como principal deixa exatamente uma principal, persistido", async () => {
    const { casaId } = await criarCasaComTresFotos("galeria-principal");

    const resposta = await chamar("PUT", `/api/admin/casas/${casaId}/fotos/${idFoto(3)}`, {
      principal: true,
    });

    expect(resposta.statusCode).toBe(200);
    const item = await obterItemCasa(casaId);
    expect(item.fotos.filter((f) => f.principal).map((f) => f.fotoId)).toEqual([idFoto(3)]);
    expect(item.publicacaoPendente).toBe(true);
  });

  it("edita o texto alternativo e preserva as demais fotos", async () => {
    const { casaId, fotos } = await criarCasaComTresFotos("galeria-edicao");

    await chamar("PUT", `/api/admin/casas/${casaId}/fotos/${idFoto(2)}`, {
      textoAlternativo: "Varanda ao entardecer",
    });

    const item = await obterItemCasa(casaId);
    expect(item.fotos[1]).toEqual({ ...fotos[1], textoAlternativo: "Varanda ao entardecer" });
    expect(item.fotos[0]).toEqual(fotos[0]);
    expect(item.fotos[2]).toEqual(fotos[2]);
  });
});

describe("DELETE .../fotos/{fotoId} (integração)", () => {
  it("remove do item, promove a nova principal (E11) e apaga o objeto do S3", async () => {
    const { casaId } = await criarCasaComTresFotos("galeria-exclusao");

    const resposta = await chamar("DELETE", `/api/admin/casas/${casaId}/fotos/${idFoto(1)}`);

    expect(resposta.statusCode).toBe(200);
    const item = await obterItemCasa(casaId);
    expect(item.fotos.map((f) => f.fotoId)).toEqual([idFoto(2), idFoto(3)]);
    expect(item.fotos.filter((f) => f.principal).map((f) => f.fotoId)).toEqual([idFoto(2)]);
    expect(item.publicacaoPendente).toBe(true);
    expect(apagarObjeto).toHaveBeenCalledWith(`midia/casas/${casaId}/${idFoto(1)}-a3f9c1.webp`);
  });

  it("foto inexistente → 404 e nada é apagado do S3", async () => {
    const { casaId } = await criarCasaComTresFotos("galeria-exclusao-404");

    const resposta = await chamar("DELETE", `/api/admin/casas/${casaId}/fotos/${idFoto(99)}`);

    expect(resposta.statusCode).toBe(404);
    expect(apagarObjeto).not.toHaveBeenCalled();
    expect((await obterItemCasa(casaId)).fotos).toHaveLength(3);
  });
});

describe("DELETE /api/admin/casas/{casaId} apaga as fotos do S3 (integração)", () => {
  it("cada foto da casa excluída tem o objeto apagado", async () => {
    const { casaId, fotos } = await criarCasaComTresFotos("galeria-casa-excluida");

    const resposta = await chamar("DELETE", `/api/admin/casas/${casaId}`);

    expect(resposta.statusCode).toBe(200);
    expect(apagarObjeto.mock.calls.map(([chave]) => chave).sort()).toEqual(
      fotos.map((f) => f.chave).sort(),
    );
  });
});

describe("controle de versão da galeria (concorrência real)", () => {
  it("duas edições simultâneas de campos diferentes (o blur do admin): as duas vencem e as duas persistem", async () => {
    const { casaId } = await criarCasaComTresFotos("galeria-blur-duplo");
    const caminho = `/api/admin/casas/${casaId}/fotos/${idFoto(2)}`;

    const [a, b] = await Promise.all([
      chamar("PUT", caminho, { legenda: "Legenda nova" }),
      chamar("PUT", caminho, { textoAlternativo: "Texto novo" }),
    ]);

    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const foto = (await obterItemCasa(casaId)).fotos[1];
    expect(foto).toMatchObject({ legenda: "Legenda nova", textoAlternativo: "Texto novo" });
  });

  it("duas gravações com a mesma versão: uma vence, a outra leva 409 e não desfaz a primeira", async () => {
    const { casaId, fotos } = await criarCasaComTresFotos("galeria-concorrencia");
    const { versao } = await obterItemCasa(casaId);

    const semFoto1 = fotos.filter((f) => f.fotoId !== idFoto(1));
    const semFoto3 = fotos.filter((f) => f.fotoId !== idFoto(3));
    const agora = "2026-12-21T14:00:00-03:00";

    const resultados = await Promise.allSettled([
      substituirFotos(casaId, semFoto1, versao, agora, ADMIN.sub),
      substituirFotos(casaId, semFoto3, versao, agora, ADMIN.sub),
    ]);

    const rejeitadas = resultados.filter((r) => r.status === "rejected");
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(rejeitadas).toHaveLength(1);
    expect((rejeitadas[0] as PromiseRejectedResult).reason).toMatchObject({
      statusCode: 409,
      codigo: "CONFLITO_VERSAO",
    });

    const item = await obterItemCasa(casaId);
    expect(item.versao).toBe(versao + 1);
    expect(item.fotos).toHaveLength(2); // nunca as duas remoções somadas nem a galeria original
  });

  it("gravar com versão desatualizada → 409, e a galeria atual fica intacta", async () => {
    const { casaId, fotos } = await criarCasaComTresFotos("galeria-versao-velha");
    const { versao } = await obterItemCasa(casaId);

    await expect(
      substituirFotos(casaId, [], versao - 1, "2026-12-21T14:00:00-03:00", ADMIN.sub),
    ).rejects.toMatchObject({ statusCode: 409, codigo: "CONFLITO_VERSAO" });

    expect((await obterItemCasa(casaId)).fotos).toEqual(fotos);
  });

  it("casa que não existe → 409, e não cria um item fantasma", async () => {
    const casaInexistente = "01HQCASAINEXISTENTE000001";

    await expect(
      substituirFotos(casaInexistente, [], 0, "2026-12-21T14:00:00-03:00", ADMIN.sub),
    ).rejects.toMatchObject({ statusCode: 409 });

    const { GetCommand } = await import("@aws-sdk/lib-dynamodb");
    const lido = await documentoDb.send(
      new GetCommand({ TableName: TABELA, Key: { PK: `CASA#${casaInexistente}`, SK: "META" } }),
    );
    expect(lido.Item).toBeUndefined();
  });
});
