/**
 * Teste de integração das rotas de bloqueio (UC-A05) contra o DynamoDB Local.
 *
 * O que só o banco de verdade prova: a transação (bloqueio + todas as noites, ou
 * nada), a condição que impede sobrescrever reserva sob corrida, o filtro por
 * dono na remoção e a consulta por GSI1. JWT e S3 seguem mockados, como nos
 * outros testes do backoffice.
 */
import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Identidade } from "../../src/lib/auth";

process.env.TABELA = "recanto-paraiso-test-admin-bloqueios";
process.env.BUCKET = "recanto-paraiso-test-bucket";

const { exigirAdmin, criarVerificadorAdmin } = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: unknown, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
}));
vi.mock("../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));

import { handler } from "../../src/handlers/api-admin";
import { handler as handlerPublico } from "../../src/handlers/api-publica";
import type { Bloqueio } from "../../src/domain/bloqueios";
import { chaveBloqueio, criarBloqueio, removerBloqueio } from "../../src/lib/bloqueios";
import { chaveOcupacao, clienteDynamoDB, documentoDb, nomeTabela } from "../../src/lib/db";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const ADMIN: Identidade = { sub: "01HQADMINTESTE" };
const CABECALHOS = { authorization: "Bearer token-de-teste" };

const CASA_VALIDA = {
  nome: "Casa do Lago",
  slug: "casa-do-lago-bloqueios",
  resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
  descricao: "## Sobre a casa\n\nUma casa de madeira espaçosa, com varanda de frente para o lago.",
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

let contadorSlug = 0;
async function criarCasa(nome = "Casa do Lago"): Promise<string> {
  contadorSlug += 1;
  const resposta = await handler(
    criarEvento("POST", "/api/admin/casas", {
      headers: CABECALHOS,
      body: JSON.stringify({ ...CASA_VALIDA, nome, slug: `casa-bloqueios-${contadorSlug}` }),
    }),
  );
  return (JSON.parse(resposta.body as string) as { casaId: string }).casaId;
}

function postBloqueio(corpo: unknown) {
  return handler(criarEvento("POST", "/api/admin/bloqueios", { headers: CABECALHOS, body: JSON.stringify(corpo) }));
}
function getBloqueios(consulta: Record<string, string> = {}) {
  return handler(criarEvento("GET", "/api/admin/bloqueios", { headers: CABECALHOS, queryStringParameters: consulta }));
}
function deleteBloqueio(bloqueioId: string) {
  return handler(criarEvento("DELETE", `/api/admin/bloqueios/${bloqueioId}`, { headers: CABECALHOS }));
}
// `JSON.parse` devolve `any`: o corpo é lido campo a campo nas asserções.
const corpoDe = (resposta: { body?: string }) => JSON.parse(resposta.body as string);

async function gravarOcupacao(casaId: string, data: string, extras: Record<string, unknown>): Promise<void> {
  await documentoDb.send(
    new PutCommand({ TableName: TABELA, Item: { ...chaveOcupacao(casaId, data), casaId, data, ...extras } }),
  );
}

async function lerOcupacao(casaId: string, data: string): Promise<Record<string, unknown> | undefined> {
  const r = await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveOcupacao(casaId, data) }));
  return r.Item;
}

async function datasOcupadas(casaId: string): Promise<string[]> {
  const r = await documentoDb.send(
    new QueryCommand({
      TableName: TABELA,
      KeyConditionExpression: "PK = :pk",
      ExpressionAttributeValues: { ":pk": `OCUPACAO#${casaId}` },
    }),
  );
  return (r.Items ?? []).map((item) => item.data as string).sort();
}

async function lerBloqueioNoBanco(bloqueioId: string): Promise<Record<string, unknown> | undefined> {
  const r = await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveBloqueio(bloqueioId) }));
  return r.Item;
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
});

describe("POST /api/admin/bloqueios (integração)", () => {
  it("caso 1: 10 a 15 grava o bloqueio e 6 ocupações BLOQUEIO apontando para ele (RN1, RN7)", async () => {
    const casaId = await criarCasa();

    const resposta = await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Manutenção da bomba" });

    expect(resposta.statusCode).toBe(201);
    const { bloqueioId, noites } = corpoDe(resposta);
    expect(noites).toHaveLength(6);

    expect(await datasOcupadas(casaId)).toEqual(noites);
    for (const noite of noites) {
      expect(await lerOcupacao(casaId, noite)).toMatchObject({ tipo: "BLOQUEIO", refId: bloqueioId, casaId });
    }
    expect(await lerBloqueioNoBanco(bloqueioId)).toMatchObject({
      casaId,
      inicio: "2099-12-10",
      fim: "2099-12-15",
      motivo: "Manutenção da bomba",
      noites,
      criadoPor: ADMIN.sub, // RN14
      GSI1PK: `BLOQUEIO#${casaId}`,
      GSI1SK: `2099-12-10#${bloqueioId}`,
    });
  });

  it("caso 2: uma única noite", async () => {
    const casaId = await criarCasa();

    const resposta = await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-10", motivo: "Visita" });

    expect(resposta.statusCode).toBe(201);
    expect(await datasOcupadas(casaId)).toEqual(["2099-12-10"]);
  });

  it("caso 4/RN3: 60 noites cabem na transação (61 itens); 74 são recusadas antes de gravar", async () => {
    const casaId = await criarCasa();

    const sessenta = await postBloqueio({ casaId, inicio: "2099-01-01", fim: "2099-03-01", motivo: "Reforma" });
    expect(sessenta.statusCode).toBe(201);
    expect(corpoDe(sessenta).totalNoites).toBe(60);
    expect(await datasOcupadas(casaId)).toHaveLength(60);

    const setentaEQuatro = await postBloqueio({ casaId, inicio: "2099-06-01", fim: "2099-08-13", motivo: "Reforma" });
    expect(setentaEQuatro.statusCode).toBe(422);
    expect(await datasOcupadas(casaId)).toHaveLength(60);
  });

  it("E2/caso 5: sobre reserva confirmada → 409 que nomeia a reserva; nada é gravado e a reserva fica intacta (RN4)", async () => {
    const casaId = await criarCasa();
    await gravarOcupacao(casaId, "2099-12-12", { tipo: "RESERVA", refId: "01HQRESERVA00000000000042" });

    const resposta = await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Manutenção" });

    expect(resposta.statusCode).toBe(409);
    expect(corpoDe(resposta).detalhes.conflitos).toEqual([
      { data: "2099-12-12", tipo: "RESERVA", reservaId: "01HQRESERVA00000000000042", status: "CONFIRMADA" },
    ]);
    expect(await datasOcupadas(casaId)).toEqual(["2099-12-12"]);
    expect(await lerOcupacao(casaId, "2099-12-12")).toMatchObject({ tipo: "RESERVA", refId: "01HQRESERVA00000000000042" });
  });

  it("caso 6: sobre solicitação pendente ainda válida → 409 SOLICITADA", async () => {
    const casaId = await criarCasa();
    await gravarOcupacao(casaId, "2099-12-12", {
      tipo: "RESERVA", refId: "01HQRESERVA00000000000043", pendente: true, expiraEm: "2099-12-01T12:00:00-03:00",
    });

    const resposta = await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Manutenção" });

    expect(resposta.statusCode).toBe(409);
    expect(corpoDe(resposta).detalhes.conflitos[0]).toMatchObject({ status: "SOLICITADA" });
  });

  it("caso 7/RN5: sobre pendência VENCIDA → 201, e a noite passa a ser do bloqueio (sem resto de pendência)", async () => {
    const casaId = await criarCasa();
    await gravarOcupacao(casaId, "2099-12-12", {
      tipo: "RESERVA", refId: "01HQRESERVA00000000000044", pendente: true,
      expiraEm: "2020-01-01T12:00:00-03:00", ttl: 1_600_000_000,
    });

    const resposta = await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Manutenção" });

    expect(resposta.statusCode).toBe(201);
    const sobrescrita = await lerOcupacao(casaId, "2099-12-12");
    expect(sobrescrita).toMatchObject({ tipo: "BLOQUEIO", refId: corpoDe(resposta).bloqueioId });
    expect(sobrescrita).not.toHaveProperty("pendente");
    expect(sobrescrita).not.toHaveProperty("expiraEm");
    expect(sobrescrita).not.toHaveProperty("ttl");
  });

  it("caso 8/E3: sobre evento externo → 409 com o canal", async () => {
    const casaId = await criarCasa();
    await gravarOcupacao(casaId, "2099-12-12", { tipo: "EXTERNO", refId: "AIRBNB:uid-1@airbnb.com" });

    const resposta = await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Manutenção" });

    expect(resposta.statusCode).toBe(409);
    expect(corpoDe(resposta).detalhes.conflitos).toEqual([{ data: "2099-12-12", tipo: "EXTERNO", canal: "AIRBNB" }]);
  });

  it("caso 9/A6: sobre outro bloqueio → 409; com a opção, cria só as livres e informa as ignoradas", async () => {
    const casaId = await criarCasa();
    const primeiro = await postBloqueio({ casaId, inicio: "2099-12-12", fim: "2099-12-13", motivo: "Primeiro" });
    const idPrimeiro = corpoDe(primeiro).bloqueioId;

    const recusado = await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Segundo" });
    expect(recusado.statusCode).toBe(409);
    expect(corpoDe(recusado).detalhes.conflitos.map((c: { bloqueioId: string }) => c.bloqueioId)).toEqual([idPrimeiro, idPrimeiro]);

    const aceito = await postBloqueio({
      casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Segundo", ignorarNoitesBloqueadas: true,
    });
    expect(aceito.statusCode).toBe(201);
    expect(corpoDe(aceito).noitesIgnoradas).toEqual(["2099-12-12", "2099-12-13"]);
    expect(corpoDe(aceito).noites).toEqual(["2099-12-10", "2099-12-11", "2099-12-14", "2099-12-15"]);
    // As noites do primeiro continuam sendo do primeiro.
    expect(await lerOcupacao(casaId, "2099-12-12")).toMatchObject({ refId: idPrimeiro });
  });

  it("E5: casa inexistente → 404 e nada gravado", async () => {
    const resposta = await postBloqueio({
      casaId: "01HQCASA000000000000009999", inicio: "2099-12-10", fim: "2099-12-11", motivo: "Teste",
    });

    expect(resposta.statusCode).toBe(404);
  });

  it("caso 19/A5: bloqueio no passado é aceito, com aviso", async () => {
    const casaId = await criarCasa();

    const resposta = await postBloqueio({ casaId, inicio: "2020-01-10", fim: "2020-01-12", motivo: "Registro histórico" });

    expect(resposta.statusCode).toBe(201);
    expect(corpoDe(resposta).avisos[0]).toMatchObject({ codigo: "BLOQUEIO_NO_PASSADO" });
  });

  it("bloqueio é por casa (RN13): mesmas datas em outra casa não conflitam", async () => {
    const [casaA, casaB] = [await criarCasa(), await criarCasa()];
    await postBloqueio({ casaId: casaA, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Motivo A" });

    const resposta = await postBloqueio({ casaId: casaB, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Motivo B" });

    expect(resposta.statusCode).toBe(201);
    expect(await datasOcupadas(casaB)).toHaveLength(3);
  });

  it("caso 17/RN7: transação que falha no meio não deixa nada (nem bloqueio, nem noites)", async () => {
    const casaId = await criarCasa();
    // A 3ª noite foi ocupada por uma reserva DEPOIS da leitura do handler: só a condição da escrita pode barrá-la.
    await gravarOcupacao(casaId, "2099-12-12", { tipo: "RESERVA", refId: "01HQRESERVA00000000000045" });
    const bloqueio: Bloqueio = {
      bloqueioId: "01HQBKQ0000000000000000777", casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Teste",
      noites: ["2099-12-10", "2099-12-11", "2099-12-12"], criadoEm: "2099-01-01T00:00:00-03:00", criadoPor: ADMIN.sub,
    };

    const resultado = await criarBloqueio(bloqueio, "2099-01-01T00:00:00-03:00");

    expect(resultado).toBe("CONFLITO");
    expect(await lerBloqueioNoBanco(bloqueio.bloqueioId)).toBeUndefined();
    expect(await datasOcupadas(casaId)).toEqual(["2099-12-12"]);
    expect(await lerOcupacao(casaId, "2099-12-12")).toMatchObject({ tipo: "RESERVA" });
  });

  it("concorrência real: dois bloqueios que se sobrepõem — um vence, o outro leva 409, e nenhuma noite tem dois donos", async () => {
    const casaId = await criarCasa();

    const [a, b] = await Promise.all([
      postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-14", motivo: "Motivo A" }),
      postBloqueio({ casaId, inicio: "2099-12-12", fim: "2099-12-16", motivo: "Motivo B" }),
    ]);

    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    const vencedor = a.statusCode === 201 ? a : b;
    expect(await datasOcupadas(casaId)).toEqual(corpoDe(vencedor).noites);
    for (const noite of corpoDe(vencedor).noites) {
      expect(await lerOcupacao(casaId, noite)).toMatchObject({ refId: corpoDe(vencedor).bloqueioId });
    }
    const perdedor = a.statusCode === 409 ? a : b;
    expect(corpoDe(perdedor).erro).toBe("DATAS_INDISPONIVEIS");
  });

  it("concorrência real: 5 pedidos idênticos ao mesmo tempo — exatamente 1 vence", async () => {
    const casaId = await criarCasa();

    const respostas = await Promise.all(
      Array.from({ length: 5 }, () => postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Disputa" })),
    );

    expect(respostas.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(respostas.filter((r) => r.statusCode === 409)).toHaveLength(4);
    expect(await datasOcupadas(casaId)).toHaveLength(3);
  });
});

describe("DELETE /api/admin/bloqueios/{bloqueioId} (integração)", () => {
  it("caso 14: libera exatamente as 6 noites e apaga o bloqueio (RN8)", async () => {
    const casaId = await criarCasa();
    const { bloqueioId } = corpoDe(await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Reforma" }));

    const resposta = await deleteBloqueio(bloqueioId);

    expect(resposta.statusCode).toBe(200);
    expect(corpoDe(resposta)).toEqual({ bloqueioId, noitesLiberadas: 6 });
    expect(await datasOcupadas(casaId)).toEqual([]);
    expect(await lerBloqueioNoBanco(bloqueioId)).toBeUndefined();
  });

  it("não apaga noites de outro bloqueio da mesma casa", async () => {
    const casaId = await criarCasa();
    const a = corpoDe(await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Motivo A" }));
    const b = corpoDe(await postBloqueio({ casaId, inicio: "2099-12-13", fim: "2099-12-15", motivo: "Motivo B" }));

    await deleteBloqueio(a.bloqueioId);

    expect(await datasOcupadas(casaId)).toEqual(b.noites);
  });

  it("caso 15/E7/RN9: remover duas vezes dá 200 nas duas", async () => {
    const casaId = await criarCasa();
    const { bloqueioId } = corpoDe(await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Reforma" }));

    const primeira = await deleteBloqueio(bloqueioId);
    const segunda = await deleteBloqueio(bloqueioId);

    expect(primeira.statusCode).toBe(200);
    expect(corpoDe(primeira).noitesLiberadas).toBe(3);
    expect(segunda.statusCode).toBe(200);
    expect(corpoDe(segunda).noitesLiberadas).toBe(0);
  });

  it("caso 16/E9: noite que virou de uma reserva NÃO é apagada; o bloqueio some e as outras são liberadas", async () => {
    const casaId = await criarCasa();
    const { bloqueioId } = corpoDe(await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Reforma" }));
    // Pendência vencida sobrescrita depois: a noite do meio passou a ser de uma reserva.
    await gravarOcupacao(casaId, "2099-12-11", { tipo: "RESERVA", refId: "01HQRESERVA00000000000046" });

    const resposta = await deleteBloqueio(bloqueioId);

    expect(resposta.statusCode).toBe(200);
    expect(corpoDe(resposta).noitesLiberadas).toBe(2);
    expect(await datasOcupadas(casaId)).toEqual(["2099-12-11"]);
    expect(await lerOcupacao(casaId, "2099-12-11")).toMatchObject({ tipo: "RESERVA", refId: "01HQRESERVA00000000000046" });
    expect(await lerBloqueioNoBanco(bloqueioId)).toBeUndefined();
  });

  it("uma RESERVA com o mesmo refId do bloqueio não é apagada (a condição confere o tipo)", async () => {
    const casaId = await criarCasa();
    const { bloqueioId } = corpoDe(await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-11", motivo: "Reforma" }));
    await gravarOcupacao(casaId, "2099-12-11", { tipo: "RESERVA", refId: bloqueioId });

    await deleteBloqueio(bloqueioId);

    expect(await lerOcupacao(casaId, "2099-12-11")).toMatchObject({ tipo: "RESERVA" });
  });

  it("concorrência real: duas remoções simultâneas — ambas 200, e as noites liberadas somam o total uma única vez", async () => {
    const casaId = await criarCasa();
    const { bloqueioId } = corpoDe(await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Reforma" }));

    const [a, b] = await Promise.all([deleteBloqueio(bloqueioId), deleteBloqueio(bloqueioId)]);

    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(corpoDe(a).noitesLiberadas + corpoDe(b).noitesLiberadas).toBe(6);
    expect(await datasOcupadas(casaId)).toEqual([]);
  });

  it("E9 sob corrida: noite que mudou de dono entre a leitura e a transação cancela tudo, sem apagar nada", async () => {
    const casaId = await criarCasa();
    const { bloqueioId, noites } = corpoDe(
      await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Reforma" }),
    );
    // O handler leu as 3 noites como próprias; depois a do meio virou de uma reserva.
    await gravarOcupacao(casaId, "2099-12-11", { tipo: "RESERVA", refId: "01HQRESERVA00000000000047" });

    const resultado = await removerBloqueio({ bloqueioId, casaId }, noites);

    expect(resultado).toBe("CONFLITO");
    expect(await lerBloqueioNoBanco(bloqueioId)).toBeDefined();
    expect(await datasOcupadas(casaId)).toEqual(noites);
    expect(await lerOcupacao(casaId, "2099-12-10")).toMatchObject({ tipo: "BLOQUEIO", refId: bloqueioId });
    expect(await lerOcupacao(casaId, "2099-12-11")).toMatchObject({ tipo: "RESERVA" });
  });

  it("E6: id sem formato de ULID → 404", async () => {
    expect((await deleteBloqueio("nao-e-ulid")).statusCode).toBe(404);
  });

  it("depois de remover, as mesmas datas podem ser bloqueadas de novo", async () => {
    const casaId = await criarCasa();
    const { bloqueioId } = corpoDe(await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Reforma" }));
    await deleteBloqueio(bloqueioId);

    const resposta = await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "De novo" });

    expect(resposta.statusCode).toBe(201);
  });
});

describe("GET /api/admin/bloqueios (integração)", () => {
  it("lista os que tocam a janela, inclusive o que começou antes dela, e deixa de fora os que terminam antes ou começam depois", async () => {
    const casaId = await criarCasa();
    const ids: Record<string, string> = {};
    for (const [nome, inicio, fim] of [
      ["termina-antes", "2098-05-01", "2098-05-10"],
      ["comeca-antes-e-entra", "2098-05-25", "2098-06-05"],
      ["dentro", "2098-06-10", "2098-06-12"],
      ["comeca-depois", "2098-07-10", "2098-07-12"],
    ] as const) {
      ids[nome] = corpoDe(await postBloqueio({ casaId, inicio, fim, motivo: nome })).bloqueioId;
    }

    const resposta = await getBloqueios({ casaId, de: "2098-06-01", ate: "2098-06-30" });

    expect(resposta.statusCode).toBe(200);
    expect(corpoDe(resposta).bloqueios.map((b: { bloqueioId: string }) => b.bloqueioId)).toEqual([ids["comeca-antes-e-entra"], ids["dentro"]]);
  });

  it("traz casa, datas, total de noites, motivo, autor e data de criação", async () => {
    const casaId = await criarCasa("Casa da Lista");
    const { bloqueioId } = corpoDe(await postBloqueio({ casaId, inicio: "2097-03-10", fim: "2097-03-14", motivo: "Natal em família" }));

    const resposta = await getBloqueios({ casaId, de: "2097-03-01", ate: "2097-03-31" });

    expect(corpoDe(resposta).bloqueios).toEqual([
      expect.objectContaining({
        bloqueioId, casaId, casaNome: "Casa da Lista", inicio: "2097-03-10", fim: "2097-03-14",
        totalNoites: 5, motivo: "Natal em família", criadoPor: ADMIN.sub, criadoEm: expect.any(String),
      }),
    ]);
  });

  it("sem casaId, junta bloqueios de várias casas, e não mistura os de outra janela", async () => {
    const [casaA, casaB] = [await criarCasa("Casa A"), await criarCasa("Casa B")];
    const a = corpoDe(await postBloqueio({ casaId: casaA, inicio: "2096-04-10", fim: "2096-04-12", motivo: "Motivo A" }));
    const b = corpoDe(await postBloqueio({ casaId: casaB, inicio: "2096-04-05", fim: "2096-04-06", motivo: "Motivo B" }));
    await postBloqueio({ casaId: casaA, inicio: "2096-09-01", fim: "2096-09-02", motivo: "fora da janela" });

    const resposta = await getBloqueios({ de: "2096-04-01", ate: "2096-04-30" });

    expect(corpoDe(resposta).bloqueios.map((x: { bloqueioId: string }) => x.bloqueioId)).toEqual([b.bloqueioId, a.bloqueioId]);
  });

  it("bloqueio removido some da lista", async () => {
    const casaId = await criarCasa();
    const { bloqueioId } = corpoDe(await postBloqueio({ casaId, inicio: "2095-04-10", fim: "2095-04-12", motivo: "X" }));
    await deleteBloqueio(bloqueioId);

    const resposta = await getBloqueios({ casaId, de: "2095-04-01", ate: "2095-04-30" });

    expect(corpoDe(resposta).bloqueios).toEqual([]);
  });
});

describe("o que o público vê (RN6, RN11, casos 12 e RN14 do UC-A02)", () => {
  it("caso 12: as noites bloqueadas aparecem ocupadas na disponibilidade pública, sem motivo, tipo nem refId", async () => {
    const casaId = await criarCasa();
    await documentoDb.send(
      new UpdateCommand({
        TableName: TABELA,
        Key: { PK: `CASA#${casaId}`, SK: "META" },
        UpdateExpression: "SET #s = :ativa",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: { ":ativa": "ATIVA" },
      }),
    );
    const { bloqueioId } = corpoDe(
      await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Segredo da família" }),
    );

    const resposta = await handlerPublico(
      criarEvento("GET", `/api/casas/${casaId}/disponibilidade`, {
        queryStringParameters: { de: "2099-12-01", ate: "2099-12-31" },
      }),
    );

    expect(resposta.statusCode).toBe(200);
    expect(corpoDe(resposta).noitesOcupadas).toEqual(["2099-12-10", "2099-12-11", "2099-12-12"]);
    for (const proibido of ["Segredo da família", "BLOQUEIO", bloqueioId, "motivo", "refId", "criadoPor"]) {
      expect(resposta.body).not.toContain(proibido);
    }
  });

  it("RN14 do UC-A02: casa com bloqueio futuro não pode ser excluída (409)", async () => {
    const casaId = await criarCasa();
    await postBloqueio({ casaId, inicio: "2099-12-10", fim: "2099-12-12", motivo: "Reforma" });

    const resposta = await handler(criarEvento("DELETE", `/api/admin/casas/${casaId}`, { headers: CABECALHOS }));

    expect(resposta.statusCode).toBe(409);
    expect(corpoDe(resposta).erro).toBe("CASA_COM_RESERVAS");
  });
});
