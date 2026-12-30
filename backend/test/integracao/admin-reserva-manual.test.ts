/**
 * Reserva manual (UC-A11) e registro de procura (UC-A18) contra o DynamoDB Local. JWT mockado,
 * como nos outros testes do backoffice.
 */
import { GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Identidade } from "../../src/lib/auth";

process.env.TABELA = "recanto-paraiso-test-reserva-manual";

const { exigirAdmin, criarVerificadorAdmin } = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: unknown, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
}));
vi.mock("../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));

import { handler } from "../../src/handlers/api-admin";
import { handler as publico } from "../../src/handlers/api-publica";
import { chaveCasa, chaveOcupacao, chavePrecos, clienteDynamoDB, documentoDb, nomeTabela } from "../../src/lib/db";
import { chaveReserva } from "../../src/lib/reservas";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const CASA = "01HQCASA000000000000000001";
const PRECOS = {
  diariaBaseCentavos: 50_000, diariaFimDeSemanaCentavos: 50_000, diasFimDeSemana: [], temporadas: [], feriados: [],
  minNoitesPadrao: 2, maxNoites: 30, taxaLimpezaCentavos: 25_000, hospedesInclusos: 6, capacidadeMaxima: 10, valorHospedeExtraPorNoiteCentavos: 0,
};
const MANUAL = { casaId: CASA, checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 4, canal: "WHATSAPP", hospede: { nome: "João Souza", telefone: "(11) 98888-7777" } };
const PEDIDO = { casaId: CASA, checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 4, nome: "Maria Silva", email: "maria@exemplo.com", telefone: "(11) 99999-9999", aceiteTermos: true, canal: "SITE" };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- corpo de resposta de teste
type Corpo = Record<string, any>;
const corpoDe = (r: { body?: string }): Corpo => JSON.parse(r.body ?? "{}") as Corpo;

const adm = (metodo: string, caminho: string, corpo: unknown) =>
  handler(criarEvento(metodo, caminho, { headers: { authorization: "Bearer t" }, body: JSON.stringify(corpo) }));
const criar = (extra: Record<string, unknown> = {}) => adm("POST", "/api/admin/reservas", { ...MANUAL, ...extra });
const editar = (id: string, extra: Record<string, unknown> = {}) => adm("PUT", `/api/admin/reservas/${id}`, { ...MANUAL, versao: 0, ...extra });
const pub = (caminho: string, corpo: unknown) => publico(criarEvento("POST", caminho, { body: JSON.stringify(corpo) }));

const item = async (chave: Record<string, string>) => (await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chave }))).Item;
const ocupacao = (data: string) => item(chaveOcupacao(CASA, data));
const procura = async (): Promise<Corpo[]> =>
  (await documentoDb.send(new QueryCommand({ TableName: TABELA, KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": "DEMANDA" } }))).Items ?? [];

describe("reserva manual (integração)", () => {
  afterAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
  });
  beforeEach(async () => {
    exigirAdmin.mockResolvedValue({ sub: "01HQADMINTESTE" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T12:00:00-03:00"));
    await apagarTabela(clienteDynamoDB, TABELA);
    await criarTabela(clienteDynamoDB, TABELA);
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chaveCasa(CASA), casaId: CASA, status: "ATIVA", nome: "Casa do Lago" } }));
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chavePrecos(CASA), casaId: CASA, ...PRECOS } }));
  });
  afterEach(() => vi.useRealTimers());

  it("nasce confirmada, com noites firmes, sem prazo nem ttl", async () => {
    const r = await criar();
    expect(r.statusCode).toBe(201);
    const { reserva } = corpoDe(r);
    expect(reserva).toMatchObject({ status: "CONFIRMADA", origem: "MANUAL", canal: "WHATSAPP", casaNome: "Casa do Lago" });
    expect(reserva).not.toHaveProperty("tokenAcessoHash");
    const noite = await ocupacao("2026-11-20");
    expect(noite).toMatchObject({ refId: reserva.reservaId, pendente: false });
    expect(noite).not.toHaveProperty("ttl");
    expect(noite).not.toHaveProperty("expiraEm");
    expect(await item(chaveReserva(reserva.reservaId))).not.toHaveProperty("ttl");
  });

  it("o valor combinado substitui o da tabela, que fica guardado", async () => {
    const { reserva } = corpoDe(await criar({ totalCentavosCombinado: 100_000 }));
    expect(reserva.valores.totalCentavos).toBe(100_000);
    expect(reserva.cotacaoTabela.totalCentavos).toBe(175_000);
  });

  it("aceita uma estadia que já passou, como concluída, mesmo abaixo do mínimo", async () => {
    const r = await criar({ checkin: "2026-09-10", checkout: "2026-09-11" });
    expect(r.statusCode).toBe(201);
    expect(corpoDe(r).reserva.status).toBe("CONCLUIDA");
  });

  it.each([
    ["sem telefone nem e-mail", { hospede: { nome: "João" } }, 422, "CONTATO_OBRIGATORIO"],
    ["acima da capacidade", { hospedes: 11 }, 422, "CAPACIDADE_EXCEDIDA"],
    ["mais de 60 noites", { checkout: "2027-02-20" }, 422, "MAXIMO_NOITES"],
    ["pedindo e-mail", { enviarEmail: true }, 422, "EMAIL_INDISPONIVEL"],
  ])("recusa %s", async (_caso, extra, status, erro) => {
    const r = await criar(extra);
    expect([r.statusCode, corpoDe(r).erro]).toEqual([status, erro]);
    expect(await ocupacao("2026-11-20")).toBeUndefined();
  });

  it("não passa por cima de um pedido do site ainda válido", async () => {
    const pedido = corpoDe(await pub("/api/solicitacoes", PEDIDO));
    const r = await criar({ checkin: "2026-11-22", checkout: "2026-11-25" });
    expect(r.statusCode).toBe(409);
    expect(corpoDe(r).detalhes.conflitos).toEqual([{ data: "2026-11-22", tipo: "RESERVA", reservaId: pedido.reservaId, status: "SOLICITADA" }]);
    expect((await ocupacao("2026-11-22"))?.refId).toBe(pedido.reservaId);
    expect(await ocupacao("2026-11-24")).toBeUndefined();
  });

  it("mudar as datas troca só as noites que mudaram", async () => {
    const { reserva } = corpoDe(await criar());
    const r = await editar(reserva.reservaId, { checkin: "2026-11-21", checkout: "2026-11-25" });
    expect(r.statusCode).toBe(200);
    expect(corpoDe(r).reserva).toMatchObject({ checkin: "2026-11-21", versao: 1 });
    expect(await ocupacao("2026-11-20")).toBeUndefined();
    for (const data of ["2026-11-21", "2026-11-24"]) expect((await ocupacao(data))?.refId).toBe(reserva.reservaId);
  });

  it("mudar para datas ocupadas não altera nada", async () => {
    const { reserva } = corpoDe(await criar());
    await criar({ checkin: "2026-11-25", checkout: "2026-11-27" });
    const r = await editar(reserva.reservaId, { checkin: "2026-11-24", checkout: "2026-11-26" });
    expect(r.statusCode).toBe(409);
    expect((await ocupacao("2026-11-20"))?.refId).toBe(reserva.reservaId);
    expect(await ocupacao("2026-11-24")).toBeUndefined();
    expect((await item(chaveReserva(reserva.reservaId)))?.checkin).toBe("2026-11-20");
  });

  it("editar com uma versão antiga é recusado", async () => {
    const { reserva } = corpoDe(await criar());
    await editar(reserva.reservaId, { hospedes: 5 });
    const r = await editar(reserva.reservaId, { hospedes: 6 });
    expect([r.statusCode, corpoDe(r).erro]).toEqual([409, "CONFLITO_VERSAO"]);
  });

  it("não deixa trocar de casa", async () => {
    const { reserva } = corpoDe(await criar());
    const r = await editar(reserva.reservaId, { casaId: "01HQCASA000000000000000002" });
    expect(corpoDe(r).erro).toBe("CASA_IMUTAVEL");
  });

  it("o registro de procura é anônimo, sem prazo, e conta pedido, fila e reserva manual", async () => {
    await pub("/api/solicitacoes", PEDIDO);
    const naFila = await pub("/api/fila", { ...PEDIDO, nome: "Pedro Alves", email: "pedro@exemplo.com", aceiteAviso: true, aceitePrivacidade: true });
    expect(naFila.statusCode).toBe(201);
    await criar({ checkin: "2026-12-10", checkout: "2026-12-12" });

    const itens = await procura();
    expect(itens.map((i) => `${String(i.tipo)}/${String(i.origem)}`).sort()).toEqual(["FILA/SITE", "RESERVA/MANUAL", "RESERVA/SITE"]);
    for (const i of itens) expect(Object.keys(i).sort()).toEqual(["PK", "SK", "casaId", "checkin", "checkout", "criadoEm", "origem", "tipo"]);
  });
});
