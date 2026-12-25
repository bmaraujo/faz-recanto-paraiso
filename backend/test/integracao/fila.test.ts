/**
 * Integração da fila de espera (UC-P09, ADR-014) contra o DynamoDB Local.
 */
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.TABELA = "recanto-paraiso-test-fila";

import { handler } from "../../src/handlers/api-publica";
import { chaveCasa, chaveOcupacao, chavePrecos, clienteDynamoDB, documentoDb, nomeTabela } from "../../src/lib/db";
import { chaveEspera } from "../../src/lib/fila";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const CASA = "01HQCASA000000000000000001";
const PRECOS = {
  diariaBaseCentavos: 50_000, diariaFimDeSemanaCentavos: 65_000, diasFimDeSemana: ["SEX", "SAB"], temporadas: [], feriados: [],
  minNoitesPadrao: 2, maxNoites: 60, taxaLimpezaCentavos: 25_000, hospedesInclusos: 6, capacidadeMaxima: 10, valorHospedeExtraPorNoiteCentavos: 5_000,
};
const SOLICITACAO = { casaId: CASA, checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7, nome: "Maria Silva", email: "maria@exemplo.com", telefone: "(11) 99999-9999", aceiteTermos: true, canal: "WHATSAPP" };
const FILA = { casaId: CASA, checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7, nome: "João Souza", email: "joao@exemplo.com", telefone: "(11) 98888-7777", aceiteAviso: true, aceitePrivacidade: true };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- corpo de resposta de teste
type Corpo = Record<string, any>;
const corpoDe = (r: { body?: string }): Corpo => JSON.parse(r.body ?? "{}") as Corpo;

const post = (caminho: string, corpo: unknown, t?: string) =>
  handler(criarEvento("POST", caminho, { body: JSON.stringify(corpo), ...(t === undefined ? {} : { queryStringParameters: { t } }) }));
const get = (caminho: string, t: string) => handler(criarEvento("GET", caminho, { queryStringParameters: { t } }));
const reservar = (extra: Record<string, unknown> = {}) => post("/api/solicitacoes", { ...SOLICITACAO, ...extra });
const entrar = (extra: Record<string, unknown> = {}) => post("/api/fila", { ...FILA, ...extra });
const cancelarReserva = (id: string, t: string) => post(`/api/solicitacoes/${id}/cancelar`, {}, t);
async function ocupacao(data: string) {
  return (await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveOcupacao(CASA, data) }))).Item;
}

describe("fila de espera (integração)", () => {
  beforeAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
  });
  afterAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T12:00:00-03:00"));
    await apagarTabela(clienteDynamoDB, TABELA);
    await criarTabela(clienteDynamoDB, TABELA);
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chaveCasa(CASA), casaId: CASA, status: "ATIVA", nome: "Casa do Lago" } }));
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chavePrecos(CASA), casaId: CASA, ...PRECOS } }));
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { PK: "CONFIG", SK: "GERAL", whatsapp: "+5511988887777", prazoSolicitacaoHoras: 48, horarioCheckin: "14:00", maxSolicitacoesPendentesPorEmail: 3 } }));
  });
  afterEach(() => vi.useRealTimers());

  it("entrar na fila de datas reservadas: 201, token uma vez, e NENHUMA noite é segurada", async () => {
    await reservar();
    const r = await entrar();
    expect(r.statusCode).toBe(201);
    const c = corpoDe(r);
    expect(c).toMatchObject({ status: "AGUARDANDO", checkin: "2026-11-20" });
    expect(c.token).toHaveLength(43);
    expect(c.expiraEm).toBe("2026-11-20T02:00:00-03:00");
    const dono = await ocupacao("2026-11-20");
    expect(dono?.refId).not.toBe(c.esperaId);
  });

  it("não guarda o token, só o hash", async () => {
    await reservar();
    const c = corpoDe(await entrar());
    const item = await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveEspera(c.esperaId) }));
    expect(JSON.stringify(item.Item)).not.toContain(c.token);
  });

  it("datas livres: 409 DATAS_LIVRES (reserve direto)", async () => {
    const r = await entrar();
    expect(r.statusCode).toBe(409);
    expect(corpoDe(r).erro).toBe("DATAS_LIVRES");
  });

  it("alguma noite ocupada de forma firme: 409 DATAS_OCUPADAS", async () => {
    await reservar();
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chaveOcupacao(CASA, "2026-11-22"), casaId: CASA, data: "2026-11-22", tipo: "BLOQUEIO", refId: "b" } }));
    const r = await entrar({ checkin: "2026-11-21", checkout: "2026-11-24" });
    // 22 está ocupada (bloqueio) — por cima de 21 reservada
    expect(r.statusCode).toBe(409);
    expect(corpoDe(r).erro).toBe("DATAS_OCUPADAS");
  });

  it("períodos que cobrem noites reservadas e livres também entram na fila", async () => {
    await reservar();
    const r = await entrar({ checkin: "2026-11-21", checkout: "2026-11-25" }); // 21,22 reservadas; 23,24 livres
    expect(r.statusCode).toBe(201);
  });

  it("posição por ordem de chegada", async () => {
    await reservar();
    const a = corpoDe(await entrar({ email: "a@exemplo.com", nome: "Ana Lima" }));
    vi.setSystemTime(new Date("2026-10-01T12:00:05-03:00"));
    const b = corpoDe(await entrar({ email: "b@exemplo.com", nome: "Bia Costa" }));
    expect(corpoDe(await get(`/api/fila/${a.esperaId}`, a.token)).posicao).toBe(1);
    expect(corpoDe(await get(`/api/fila/${b.esperaId}`, b.token)).posicao).toBe(2);
  });

  it("limite por e-mail: a 4ª entrada é recusada", async () => {
    await reservar();
    for (let i = 0; i < 3; i += 1) expect((await entrar()).statusCode).toBe(201);
    const r = await entrar();
    expect(r.statusCode).toBe(429);
    expect(corpoDe(r).erro).toBe("LIMITE_DA_FILA");
  });

  it("limite por casa: a 11ª pessoa é recusada", async () => {
    await reservar();
    for (let i = 0; i < 10; i += 1) expect((await entrar({ email: `p${String(i)}@exemplo.com`, nome: `Pessoa Número${String(i)}` })).statusCode).toBe(201);
    const r = await entrar({ email: "ultima@exemplo.com", nome: "Ultima Pessoa" });
    expect(r.statusCode).toBe(409);
    expect(corpoDe(r).erro).toBe("FILA_CHEIA");
  });

  it("honeypot: 201 falso, nada gravado", async () => {
    await reservar();
    const r = await entrar({ _hp: "robo" });
    expect(r.statusCode).toBe(201);
    const item = await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveEspera(corpoDe(r).esperaId) }));
    expect(item.Item).toBeUndefined();
  });

  it("token errado: mesmo 404 para consulta e cancelamento", async () => {
    await reservar();
    const c = corpoDe(await entrar());
    expect((await get(`/api/fila/${c.esperaId}`, "x".repeat(43))).statusCode).toBe(404);
    expect((await post(`/api/fila/${c.esperaId}/cancelar`, {}, "x".repeat(43))).statusCode).toBe(404);
  });

  it("sair da fila é idempotente e devolve a vaga do e-mail", async () => {
    await reservar();
    const c = corpoDe(await entrar());
    expect((await post(`/api/fila/${c.esperaId}/cancelar`, {}, c.token)).statusCode).toBe(200);
    expect((await post(`/api/fila/${c.esperaId}/cancelar`, {}, c.token)).statusCode).toBe(200);
    for (let i = 0; i < 3; i += 1) expect((await entrar()).statusCode).toBe(201); // 3 vagas de novo
  });

  describe("promoção", () => {
    it("o dono cancela: o primeiro da fila vira reserva SOLICITADA de 48 h, com o MESMO token", async () => {
      const dono = corpoDe(await reservar());
      const fila = corpoDe(await entrar());
      expect((await cancelarReserva(dono.reservaId, dono.token)).statusCode).toBe(200);

      const r = await get(`/api/fila/${fila.esperaId}`, fila.token);
      const c = corpoDe(r);
      expect(c.status).toBe("PROMOVIDA");
      expect(c.reservaId).toBe(fila.esperaId);
      expect(c.whatsappUrl).toContain("wa.me/5511988887777");
      expect(decodeURIComponent(c.whatsappUrl)).toContain(`Código: ${c.codigo}`);

      // o mesmo token abre a reserva
      const reserva = corpoDe(await get(`/api/solicitacoes/${c.reservaId}`, fila.token));
      expect(reserva).toMatchObject({ status: "SOLICITADA" });
      expect(reserva.expiraEm).toBe("2026-10-03T12:00:00-03:00");
      expect(await ocupacao("2026-11-21")).toMatchObject({ refId: fila.esperaId, pendente: true });
    });

    it("com duas entradas iguais, só a primeira a chegar é promovida; a outra continua aguardando", async () => {
      const dono = corpoDe(await reservar());
      const a = corpoDe(await entrar({ email: "a@exemplo.com", nome: "Ana Lima" }));
      vi.setSystemTime(new Date("2026-10-01T12:00:05-03:00"));
      const b = corpoDe(await entrar({ email: "b@exemplo.com", nome: "Bia Costa" }));
      await cancelarReserva(dono.reservaId, dono.token);

      expect(corpoDe(await get(`/api/fila/${b.esperaId}`, b.token))).toMatchObject({ status: "AGUARDANDO", posicao: 1 });
      expect(corpoDe(await get(`/api/fila/${a.esperaId}`, a.token)).status).toBe("PROMOVIDA");
    });

    it("entradas de períodos que não se sobrepõem são promovidas juntas", async () => {
      const dono = corpoDe(await reservar({ checkin: "2026-11-20", checkout: "2026-11-26" }));
      const a = corpoDe(await entrar({ email: "a@exemplo.com", nome: "Ana Lima", checkin: "2026-11-20", checkout: "2026-11-22" }));
      const b = corpoDe(await entrar({ email: "b@exemplo.com", nome: "Bia Costa", checkin: "2026-11-23", checkout: "2026-11-25" }));
      await cancelarReserva(dono.reservaId, dono.token);
      expect(corpoDe(await get(`/api/fila/${a.esperaId}`, a.token)).status).toBe("PROMOVIDA");
      expect(corpoDe(await get(`/api/fila/${b.esperaId}`, b.token)).status).toBe("PROMOVIDA");
    });

    it("se só parte das noites liberou, continua aguardando", async () => {
      const dono = corpoDe(await reservar({ checkin: "2026-11-20", checkout: "2026-11-22" }));
      const outro = corpoDe(await reservar({ email: "x@exemplo.com", checkin: "2026-11-22", checkout: "2026-11-24" }));
      const fila = corpoDe(await entrar({ checkin: "2026-11-21", checkout: "2026-11-24" }));
      await cancelarReserva(dono.reservaId, dono.token);
      expect(corpoDe(await get(`/api/fila/${fila.esperaId}`, fila.token)).status).toBe("AGUARDANDO");
      await cancelarReserva(outro.reservaId, outro.token);
      expect(corpoDe(await get(`/api/fila/${fila.esperaId}`, fila.token)).status).toBe("PROMOVIDA");
    });

    it("o dono expira sem ninguém cancelar: a visita à fila promove", async () => {
      await reservar();
      const fila = corpoDe(await entrar());
      vi.setSystemTime(new Date("2026-10-03T12:00:01-03:00"));
      expect(corpoDe(await get(`/api/fila/${fila.esperaId}`, fila.token)).status).toBe("PROMOVIDA");
    });

    it("entrada vencida (12 h antes do check-in) vira EXPIRADA e não é promovida", async () => {
      const dono = corpoDe(await reservar());
      const fila = corpoDe(await entrar());
      vi.setSystemTime(new Date("2026-11-20T03:00:00-03:00"));
      await cancelarReserva(dono.reservaId, dono.token);
      expect(corpoDe(await get(`/api/fila/${fila.esperaId}`, fila.token)).status).toBe("EXPIRADA");
      expect(await ocupacao("2026-11-20")).toBeUndefined();
    });

    it("promover não passa do limite de pendentes do e-mail: a entrada segue aguardando", async () => {
      const dono = corpoDe(await reservar());
      const fila = corpoDe(await entrar({ email: "joao@exemplo.com" }));
      for (const [ini, fim] of [["2026-12-01", "2026-12-03"], ["2026-12-10", "2026-12-12"], ["2026-12-20", "2026-12-22"]]) {
        expect((await reservar({ email: "joao@exemplo.com", nome: "João Souza", checkin: ini, checkout: fim })).statusCode).toBe(201);
      }
      await cancelarReserva(dono.reservaId, dono.token);
      expect(corpoDe(await get(`/api/fila/${fila.esperaId}`, fila.token)).status).toBe("AGUARDANDO");
    });

    it("CONCORRÊNCIA: várias visitas ao mesmo tempo promovem a entrada uma única vez", async () => {
      const dono = corpoDe(await reservar());
      const fila = corpoDe(await entrar());
      await cancelarReserva(dono.reservaId, dono.token); // já promove; as visitas só confirmam
      const respostas = await Promise.all(Array.from({ length: 6 }, () => get(`/api/fila/${fila.esperaId}`, fila.token)));
      for (const r of respostas) expect(corpoDe(r).status).toBe("PROMOVIDA");
      const noites = ["2026-11-20", "2026-11-21", "2026-11-22"];
      for (const n of noites) expect((await ocupacao(n))?.refId).toBe(fila.esperaId);
    });

    it("CONCORRÊNCIA: nova solicitação e promoção disputando as mesmas noites — nunca dois donos", async () => {
      const dono = corpoDe(await reservar());
      const fila = corpoDe(await entrar());
      await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...(await documentoDb.send(new GetCommand({ TableName: TABELA, Key: { PK: `RESERVA#${dono.reservaId}`, SK: "META" } }))).Item, status: "SOLICITADA" } }));
      const [cancel, nova] = await Promise.all([cancelarReserva(dono.reservaId, dono.token), reservar({ email: "novo@exemplo.com", nome: "Novo Cliente" })]);
      expect(cancel.statusCode).toBe(200);
      const donos = new Set<string>();
      for (const n of ["2026-11-20", "2026-11-21", "2026-11-22"]) {
        const o = await ocupacao(n);
        if (o !== undefined) donos.add(String(o.refId));
      }
      expect(donos.size).toBeLessThanOrEqual(1);
      void fila;
      void nova;
    });
  });
});
