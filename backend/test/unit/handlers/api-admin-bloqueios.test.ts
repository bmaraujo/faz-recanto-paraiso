import type { APIGatewayProxyEventV2 } from "aws-lambda";
import type { Casa } from "@recanto/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Bloqueio, OcupacaoDetalhada } from "../../../src/domain/bloqueios";
import type { Identidade } from "../../../src/lib/auth";
import type { ResultadoEscrita } from "../../../src/lib/bloqueios";
import { ErroHttp } from "../../../src/lib/erros";
import { criarEvento } from "../../evento-teste";

const {
  exigirAdmin,
  criarVerificadorAdmin,
  obterCasa,
  listarCasas,
  consultarOcupacoesDetalhadas,
  criarBloqueio,
  obterBloqueio,
  listarBloqueiosDaCasa,
  removerBloqueio,
} = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: APIGatewayProxyEventV2, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
  obterCasa: vi.fn<(casaId: string) => Promise<Casa | undefined>>(),
  listarCasas: vi.fn<() => Promise<Casa[]>>(),
  consultarOcupacoesDetalhadas: vi.fn<(casaId: string, de: string, ate: string) => Promise<OcupacaoDetalhada[]>>(),
  criarBloqueio: vi.fn<(bloqueio: Bloqueio, agora: string) => Promise<ResultadoEscrita>>(),
  obterBloqueio: vi.fn<(bloqueioId: string) => Promise<Bloqueio | undefined>>(),
  listarBloqueiosDaCasa: vi.fn<(casaId: string, de: string, ate: string) => Promise<Bloqueio[]>>(),
  removerBloqueio: vi.fn<(bloqueio: Pick<Bloqueio, "bloqueioId" | "casaId">, noites: readonly string[]) => Promise<ResultadoEscrita>>(),
}));

vi.mock("../../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));
vi.mock("../../../src/lib/db", () => ({ obterCasa, listarCasas }));
vi.mock("../../../src/lib/s3", () => ({}));
vi.mock("../../../src/lib/bloqueios", () => ({
  consultarOcupacoesDetalhadas,
  criarBloqueio,
  obterBloqueio,
  listarBloqueiosDaCasa,
  removerBloqueio,
}));

import { handler } from "../../../src/handlers/api-admin";

const ADMIN = { sub: "01HQADMINTESTE" };
// ULIDs de verdade: o alfabeto de Crockford não tem I, L, O nem U.
const CASA_ID = "01HQCASA000000000000000001";
const OUTRA_CASA_ID = "01HQCASB000000000000000001";
const BLOQUEIO_ID = "01HQBKQ0000000000000000001";

const CASA = { casaId: CASA_ID, nome: "Casa do Lago" } as Casa;
const OUTRA_CASA = { casaId: OUTRA_CASA_ID, nome: "Casa da Mata" } as Casa;

const CORPO_VALIDO = {
  casaId: CASA_ID,
  inicio: "2026-12-10",
  fim: "2026-12-15",
  motivo: "Manutenção da bomba d'água",
};

function bloqueio(extras: Partial<Bloqueio> = {}): Bloqueio {
  return {
    bloqueioId: BLOQUEIO_ID,
    casaId: CASA_ID,
    inicio: "2026-12-10",
    fim: "2026-12-12",
    motivo: "Reforma",
    noites: ["2026-12-10", "2026-12-11", "2026-12-12"],
    criadoEm: "2026-12-01T10:00:00-03:00",
    criadoPor: ADMIN.sub,
    ...extras,
  };
}

function eventoPost(corpo: unknown): APIGatewayProxyEventV2 {
  return criarEvento("POST", "/api/admin/bloqueios", {
    headers: { authorization: "Bearer token-de-teste" },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

function eventoGet(consulta: Record<string, string | undefined> = {}): APIGatewayProxyEventV2 {
  return criarEvento("GET", "/api/admin/bloqueios", {
    headers: { authorization: "Bearer token-de-teste" },
    queryStringParameters: consulta,
  });
}

function eventoDelete(bloqueioId: string): APIGatewayProxyEventV2 {
  return criarEvento("DELETE", `/api/admin/bloqueios/${bloqueioId}`, {
    headers: { authorization: "Bearer token-de-teste" },
  });
}

// `JSON.parse` devolve `any`: o corpo é lido campo a campo nas asserções.
const corpoDe = (resposta: { body?: string }) => JSON.parse(resposta.body as string);

beforeEach(() => {
  for (const mock of [
    exigirAdmin, obterCasa, listarCasas, consultarOcupacoesDetalhadas, criarBloqueio,
    obterBloqueio, listarBloqueiosDaCasa, removerBloqueio,
  ]) mock.mockReset();
  exigirAdmin.mockResolvedValue(ADMIN);
  obterCasa.mockResolvedValue(CASA);
  listarCasas.mockResolvedValue([CASA, OUTRA_CASA]);
  consultarOcupacoesDetalhadas.mockResolvedValue([]);
  criarBloqueio.mockResolvedValue("OK");
  obterBloqueio.mockResolvedValue(bloqueio());
  listarBloqueiosDaCasa.mockResolvedValue([]);
  removerBloqueio.mockResolvedValue("OK");
});

describe("autenticação (RN8)", () => {
  it("as três rotas exigem admin e não tocam o banco sem ele", async () => {
    exigirAdmin.mockRejectedValue(new ErroHttp(401, "NAO_AUTENTICADO", "Autenticação necessária."));

    for (const evento of [eventoPost(CORPO_VALIDO), eventoGet(), eventoDelete(BLOQUEIO_ID)]) {
      expect((await handler(evento)).statusCode).toBe(401);
    }
    expect(criarBloqueio).not.toHaveBeenCalled();
    expect(removerBloqueio).not.toHaveBeenCalled();
    expect(listarCasas).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/bloqueios (UC-A05)", () => {
  it("caso 1: cria o bloqueio de 10 a 15 com as 6 noites e responde 201 no contrato", async () => {
    const resposta = await handler(eventoPost(CORPO_VALIDO));

    expect(resposta.statusCode).toBe(201);
    const corpo = corpoDe(resposta);
    expect(corpo).toMatchObject({
      casaId: CASA_ID,
      inicio: "2026-12-10",
      fim: "2026-12-15",
      motivo: "Manutenção da bomba d'água",
      totalNoites: 6,
      noitesIgnoradas: [],
      criadoPor: ADMIN.sub,
    });
    expect(corpo.noites).toEqual(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"]);
    expect(corpo.bloqueioId).toMatch(/^[0-9A-Z]{26}$/);
    expect(criarBloqueio).toHaveBeenCalledTimes(1);
    expect(consultarOcupacoesDetalhadas).toHaveBeenCalledWith(CASA_ID, "2026-12-10", "2026-12-15");
  });

  it("caso 2/A1: uma única noite", async () => {
    const resposta = await handler(eventoPost({ ...CORPO_VALIDO, inicio: "2026-12-10", fim: "2026-12-10" }));

    expect(resposta.statusCode).toBe(201);
    expect(corpoDe(resposta)).toMatchObject({ noites: ["2026-12-10"], totalNoites: 1 });
  });

  it("RN6: o motivo é gravado sem espaços nas pontas", async () => {
    await handler(eventoPost({ ...CORPO_VALIDO, motivo: "  Reforma do telhado  " }));

    expect((criarBloqueio.mock.calls[0]?.[0] as Bloqueio).motivo).toBe("Reforma do telhado");
  });

  it("casos 10 e 11 / corpo inválido: 400 antes de qualquer leitura", async () => {
    for (const corpo of [
      { ...CORPO_VALIDO, motivo: "" },
      { ...CORPO_VALIDO, motivo: "a".repeat(300) },
      { ...CORPO_VALIDO, casaId: "x" },
      { ...CORPO_VALIDO, inicio: "2026-02-30" },
      {},
      "não é json {",
    ]) {
      const resposta = await handler(eventoPost(corpo));
      expect(resposta.statusCode).toBe(400);
      expect(corpoDe(resposta)).toMatchObject({ erro: "ENTRADA_INVALIDA" });
    }
    expect(obterCasa).not.toHaveBeenCalled();
    expect(criarBloqueio).not.toHaveBeenCalled();
  });

  it("E1/caso 3: fim antes de inicio → 422 INTERVALO_INVALIDO, com os campos marcados", async () => {
    const resposta = await handler(eventoPost({ ...CORPO_VALIDO, inicio: "2026-12-15", fim: "2026-12-10" }));

    expect(resposta.statusCode).toBe(422);
    expect(corpoDe(resposta)).toMatchObject({ erro: "INTERVALO_INVALIDO", detalhes: { campos: ["inicio", "fim"] } });
    expect(criarBloqueio).not.toHaveBeenCalled();
  });

  it("E4/caso 4: 74 noites → 422 MAXIMO_NOITES com orientação, sem consultar o banco", async () => {
    const resposta = await handler(eventoPost({ ...CORPO_VALIDO, inicio: "2027-01-01", fim: "2027-03-15" }));

    expect(resposta.statusCode).toBe(422);
    expect(corpoDe(resposta)).toMatchObject({ erro: "MAXIMO_NOITES" });
    expect(corpoDe(resposta).mensagem).toContain("divida");
    expect(obterCasa).not.toHaveBeenCalled();
  });

  it("E5: casa inexistente → 404", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoPost(CORPO_VALIDO));

    expect(resposta.statusCode).toBe(404);
    expect(criarBloqueio).not.toHaveBeenCalled();
  });

  it("E2/caso 5: sobre reserva confirmada → 409 que NOMEIA a reserva e não grava nada", async () => {
    consultarOcupacoesDetalhadas.mockResolvedValue([
      { data: "2026-12-12", tipo: "RESERVA", refId: "01HQRESERVA00000000000042" },
    ]);

    const resposta = await handler(eventoPost(CORPO_VALIDO));

    expect(resposta.statusCode).toBe(409);
    expect(corpoDe(resposta)).toMatchObject({
      erro: "DATAS_INDISPONIVEIS",
      detalhes: {
        conflitos: [
          { data: "2026-12-12", tipo: "RESERVA", reservaId: "01HQRESERVA00000000000042", status: "CONFIRMADA" },
        ],
      },
    });
    expect(corpoDe(resposta).mensagem).toContain("Cancele a reserva");
    expect(criarBloqueio).not.toHaveBeenCalled();
  });

  it("caso 8/E3: sobre evento externo → 409 com o canal", async () => {
    consultarOcupacoesDetalhadas.mockResolvedValue([
      { data: "2026-12-12", tipo: "EXTERNO", refId: "AIRBNB:uid-1@airbnb.com" },
    ]);

    const resposta = await handler(eventoPost(CORPO_VALIDO));

    expect(resposta.statusCode).toBe(409);
    expect(corpoDe(resposta).detalhes.conflitos).toEqual([{ data: "2026-12-12", tipo: "EXTERNO", canal: "AIRBNB" }]);
  });

  it("caso 7/RN5: pendência vencida não impede o bloqueio", async () => {
    consultarOcupacoesDetalhadas.mockResolvedValue([
      { data: "2026-12-12", tipo: "RESERVA", refId: "01HQRESERVA00000000000042", pendente: true, expiraEm: "2020-01-01T00:00:00-03:00" },
    ]);

    const resposta = await handler(eventoPost(CORPO_VALIDO));

    expect(resposta.statusCode).toBe(201);
    expect(corpoDe(resposta).totalNoites).toBe(6);
  });

  describe("A6/caso 9: sobre outro bloqueio", () => {
    const JA_BLOQUEADA = [{ data: "2026-12-12", tipo: "BLOQUEIO" as const, refId: "01HQOUTROBLOQUEIO00000001" }];

    it("sem a opção → 409", async () => {
      consultarOcupacoesDetalhadas.mockResolvedValue(JA_BLOQUEADA);

      const resposta = await handler(eventoPost(CORPO_VALIDO));

      expect(resposta.statusCode).toBe(409);
      expect(criarBloqueio).not.toHaveBeenCalled();
    });

    it("com `ignorarNoitesBloqueadas` → 201 só com as livres e `noitesIgnoradas` informadas", async () => {
      consultarOcupacoesDetalhadas.mockResolvedValue(JA_BLOQUEADA);

      const resposta = await handler(eventoPost({ ...CORPO_VALIDO, ignorarNoitesBloqueadas: true }));

      expect(resposta.statusCode).toBe(201);
      const corpo = corpoDe(resposta);
      expect(corpo.noitesIgnoradas).toEqual(["2026-12-12"]);
      expect(corpo.totalNoites).toBe(5);
      expect(corpo.noites).not.toContain("2026-12-12");
      expect(corpo).toMatchObject({ inicio: "2026-12-10", fim: "2026-12-15" }); // o pedido original fica registrado
      expect((criarBloqueio.mock.calls[0]?.[0] as Bloqueio).noites).toHaveLength(5);
    });
  });

  it("A5/caso 19: bloqueio que começa no passado é aceito, com aviso", async () => {
    const resposta = await handler(eventoPost({ ...CORPO_VALIDO, inicio: "2020-01-10", fim: "2020-01-12" }));

    expect(resposta.statusCode).toBe(201);
    expect(corpoDe(resposta).avisos).toEqual([expect.objectContaining({ codigo: "BLOQUEIO_NO_PASSADO" })]);
  });

  it("bloqueio no futuro não traz aviso", async () => {
    const resposta = await handler(eventoPost({ ...CORPO_VALIDO, inicio: "2099-01-10", fim: "2099-01-12" }));

    expect(corpoDe(resposta).avisos).toEqual([]);
  });

  it("RN7/E: corrida na gravação → relê as ocupações e tenta de novo; sucesso na segunda", async () => {
    criarBloqueio.mockResolvedValueOnce("CONFLITO").mockResolvedValueOnce("OK");

    const resposta = await handler(eventoPost(CORPO_VALIDO));

    expect(resposta.statusCode).toBe(201);
    expect(criarBloqueio).toHaveBeenCalledTimes(2);
    expect(consultarOcupacoesDetalhadas).toHaveBeenCalledTimes(2);
  });

  it("corrida em que a releitura já mostra a reserva nova → 409 com o conflito ATUAL", async () => {
    criarBloqueio.mockResolvedValue("CONFLITO");
    consultarOcupacoesDetalhadas
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ data: "2026-12-13", tipo: "RESERVA", refId: "01HQRESERVA00000000000099" }]);

    const resposta = await handler(eventoPost(CORPO_VALIDO));

    expect(resposta.statusCode).toBe(409);
    expect(corpoDe(resposta).detalhes.conflitos).toEqual([
      expect.objectContaining({ data: "2026-12-13", reservaId: "01HQRESERVA00000000000099" }),
    ]);
    expect(criarBloqueio).toHaveBeenCalledTimes(1);
  });

  it("conflito persistente esgota 3 tentativas e responde 409 sem afirmar conflitos que não viu", async () => {
    criarBloqueio.mockResolvedValue("CONFLITO");

    const resposta = await handler(eventoPost(CORPO_VALIDO));

    expect(resposta.statusCode).toBe(409);
    expect(corpoDe(resposta)).toMatchObject({ erro: "DATAS_INDISPONIVEIS", detalhes: { conflitos: [] } });
    expect(criarBloqueio).toHaveBeenCalledTimes(3);
  });

  it("RN14: grava criadoPor (sub do admin) e criadoEm", async () => {
    await handler(eventoPost(CORPO_VALIDO));

    expect(criarBloqueio.mock.calls[0]?.[0]).toMatchObject({ criadoPor: ADMIN.sub, criadoEm: expect.stringMatching(/-03:00$/) });
  });
});

describe("GET /api/admin/bloqueios (UC-A05)", () => {
  it("sem casaId, junta as casas, com o nome, ordenado por início", async () => {
    listarBloqueiosDaCasa.mockImplementation(async (casaId) =>
      casaId === CASA_ID
        ? [bloqueio({ bloqueioId: "B2", inicio: "2026-12-24", fim: "2026-12-26", noites: ["a", "b", "c"], motivo: "Natal" })]
        : [bloqueio({ bloqueioId: "B1", casaId: OUTRA_CASA_ID, inicio: "2026-12-10", fim: "2026-12-12" })],
    );

    const resposta = await handler(eventoGet({ de: "2026-12-01", ate: "2026-12-31" }));

    expect(resposta.statusCode).toBe(200);
    const { bloqueios } = corpoDe(resposta);
    expect(bloqueios.map((b: { bloqueioId: string }) => b.bloqueioId)).toEqual(["B1", "B2"]);
    expect(bloqueios[0]).toMatchObject({ casaId: OUTRA_CASA_ID, casaNome: "Casa da Mata", totalNoites: 3, motivo: "Reforma", criadoPor: ADMIN.sub });
    expect(bloqueios[1]).toMatchObject({ casaNome: "Casa do Lago", totalNoites: 3, motivo: "Natal" });
    expect(listarBloqueiosDaCasa).toHaveBeenCalledWith(CASA_ID, "2026-12-01", "2026-12-31");
    expect(listarBloqueiosDaCasa).toHaveBeenCalledWith(OUTRA_CASA_ID, "2026-12-01", "2026-12-31");
  });

  it("com casaId, lista só aquela casa", async () => {
    const resposta = await handler(eventoGet({ casaId: CASA_ID, de: "2026-12-01", ate: "2026-12-31" }));

    expect(resposta.statusCode).toBe(200);
    expect(listarCasas).not.toHaveBeenCalled();
    expect(listarBloqueiosDaCasa).toHaveBeenCalledTimes(1);
  });

  it("empate de início desempata pelo nome da casa", async () => {
    listarBloqueiosDaCasa.mockImplementation(async (casaId) => [bloqueio({ bloqueioId: casaId, casaId })]);

    const resposta = await handler(eventoGet({ de: "2026-12-01", ate: "2026-12-31" }));

    expect(corpoDe(resposta).bloqueios.map((b: { casaNome: string }) => b.casaNome)).toEqual(["Casa da Mata", "Casa do Lago"]);
  });

  it("casaId de casa inexistente → 404", async () => {
    obterCasa.mockResolvedValue(undefined);

    expect((await handler(eventoGet({ casaId: CASA_ID }))).statusCode).toBe(404);
  });

  it("sem datas, consulta de hoje até 13 meses à frente", async () => {
    await handler(eventoGet());

    const [, de, ate] = listarBloqueiosDaCasa.mock.calls[0] as [string, string, string];
    expect(de).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(ate > de).toBe(true);
    const meses = (Number(ate.slice(0, 4)) - Number(de.slice(0, 4))) * 12 + (Number(ate.slice(5, 7)) - Number(de.slice(5, 7)));
    expect(meses).toBe(13);
  });

  it("intervalo máximo: 13 meses passa, 13 meses e 1 dia não", async () => {
    expect((await handler(eventoGet({ de: "2026-01-01", ate: "2027-02-01" }))).statusCode).toBe(200);

    const resposta = await handler(eventoGet({ de: "2026-01-01", ate: "2027-02-02" }));
    expect(resposta.statusCode).toBe(422);
    expect(corpoDe(resposta)).toMatchObject({ erro: "INTERVALO_INVALIDO" });
  });

  it("ate antes de de → 422", async () => {
    expect((await handler(eventoGet({ de: "2026-12-10", ate: "2026-12-01" }))).statusCode).toBe(422);
  });

  it("filtro malformado → 400, sem tocar no banco", async () => {
    for (const consulta of [{ casaId: "x" }, { de: "ontem" }, { ate: "2026-13-01" }]) {
      expect((await handler(eventoGet(consulta))).statusCode).toBe(400);
    }
    expect(listarCasas).not.toHaveBeenCalled();
    expect(listarBloqueiosDaCasa).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/admin/bloqueios/{bloqueioId} (UC-A05)", () => {
  it("caso 14: apaga o bloqueio e SÓ as noites dele, e informa quantas liberou", async () => {
    consultarOcupacoesDetalhadas.mockResolvedValue([
      { data: "2026-12-10", tipo: "BLOQUEIO", refId: BLOQUEIO_ID },
      { data: "2026-12-11", tipo: "BLOQUEIO", refId: BLOQUEIO_ID },
      { data: "2026-12-12", tipo: "BLOQUEIO", refId: BLOQUEIO_ID },
    ]);

    const resposta = await handler(eventoDelete(BLOQUEIO_ID));

    expect(resposta.statusCode).toBe(200);
    expect(corpoDe(resposta)).toEqual({ bloqueioId: BLOQUEIO_ID, noitesLiberadas: 3 });
    expect(removerBloqueio).toHaveBeenCalledWith(expect.objectContaining({ bloqueioId: BLOQUEIO_ID }), [
      "2026-12-10", "2026-12-11", "2026-12-12",
    ]);
  });

  it("E9/caso 16: noite que virou de outra reserva fica de fora da remoção", async () => {
    consultarOcupacoesDetalhadas.mockResolvedValue([
      { data: "2026-12-10", tipo: "BLOQUEIO", refId: BLOQUEIO_ID },
      { data: "2026-12-11", tipo: "RESERVA", refId: "01HQRESERVA00000000000042" },
      { data: "2026-12-12", tipo: "BLOQUEIO", refId: "01HQOUTROBLOQUEIO00000001" },
    ]);

    const resposta = await handler(eventoDelete(BLOQUEIO_ID));

    expect(corpoDe(resposta).noitesLiberadas).toBe(1);
    expect(removerBloqueio.mock.calls[0]?.[1]).toEqual(["2026-12-10"]);
  });

  it("caso 15/E7/RN9: bloqueio que já não existe → 200 com 0 noites, sem tentar apagar", async () => {
    obterBloqueio.mockResolvedValue(undefined);

    const resposta = await handler(eventoDelete(BLOQUEIO_ID));

    expect(resposta.statusCode).toBe(200);
    expect(corpoDe(resposta)).toEqual({ bloqueioId: BLOQUEIO_ID, noitesLiberadas: 0 });
    expect(removerBloqueio).not.toHaveBeenCalled();
  });

  it("E6: id que nem tem formato de ULID → 404, sem ir ao banco", async () => {
    const resposta = await handler(eventoDelete("qualquer-coisa"));

    expect(resposta.statusCode).toBe(404);
    expect(obterBloqueio).not.toHaveBeenCalled();
  });

  it("corrida na remoção: relê e conclui na segunda tentativa", async () => {
    removerBloqueio.mockResolvedValueOnce("CONFLITO").mockResolvedValueOnce("OK");

    const resposta = await handler(eventoDelete(BLOQUEIO_ID));

    expect(resposta.statusCode).toBe(200);
    expect(removerBloqueio).toHaveBeenCalledTimes(2);
    expect(obterBloqueio).toHaveBeenCalledTimes(2);
  });

  it("outra remoção concluiu no meio: a releitura não acha o bloqueio e responde 200", async () => {
    removerBloqueio.mockResolvedValue("CONFLITO");
    obterBloqueio.mockResolvedValueOnce(bloqueio()).mockResolvedValueOnce(undefined);

    const resposta = await handler(eventoDelete(BLOQUEIO_ID));

    expect(resposta.statusCode).toBe(200);
    expect(corpoDe(resposta).noitesLiberadas).toBe(0);
  });

  it("conflito persistente esgota 3 tentativas e responde 409", async () => {
    removerBloqueio.mockResolvedValue("CONFLITO");

    const resposta = await handler(eventoDelete(BLOQUEIO_ID));

    expect(resposta.statusCode).toBe(409);
    expect(removerBloqueio).toHaveBeenCalledTimes(3);
  });

  it("consulta as ocupações pelo intervalo do bloqueio, na casa dele", async () => {
    await handler(eventoDelete(BLOQUEIO_ID));

    expect(consultarOcupacoesDetalhadas).toHaveBeenCalledWith(CASA_ID, "2026-12-10", "2026-12-12");
  });
});

describe("roteamento", () => {
  it("método não suportado em /api/admin/bloqueios → 404", async () => {
    const resposta = await handler(
      criarEvento("PUT", "/api/admin/bloqueios", { headers: { authorization: "Bearer x" } }),
    );

    expect(resposta.statusCode).toBe(404);
  });

  it("GET em /api/admin/bloqueios/{id} não existe (só DELETE) → 404", async () => {
    const resposta = await handler(
      criarEvento("GET", `/api/admin/bloqueios/${BLOQUEIO_ID}`, { headers: { authorization: "Bearer x" } }),
    );

    expect(resposta.statusCode).toBe(404);
  });
});
