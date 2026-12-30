/** Dashboard (UC-A18) contra o DynamoDB Local. JWT mockado. */
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Identidade } from "../../src/lib/auth";

process.env.TABELA = "recanto-paraiso-test-admin-painel";

const { exigirAdmin, criarVerificadorAdmin } = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: unknown, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
}));
vi.mock("../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));

import { handler } from "../../src/handlers/api-admin";
import { handler as publico } from "../../src/handlers/api-publica";
import { chaveCasa, chavePrecos, clienteDynamoDB, documentoDb, nomeTabela } from "../../src/lib/db";
import { ErroHttp } from "../../src/lib/erros";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const CASA = "01HQCASA000000000000000001";
const AGORA_ISO = "2026-10-10T12:00:00-03:00";
const PRECOS = {
  diariaBaseCentavos: 50_000, diariaFimDeSemanaCentavos: 50_000, diasFimDeSemana: [], temporadas: [],
  feriados: [{ id: "f1", nome: "Finados", inicio: "2026-10-31", fim: "2026-11-02", diariaCentavos: 60_000, minNoites: 2 }],
  minNoitesPadrao: 2, maxNoites: 30, taxaLimpezaCentavos: 25_000, hospedesInclusos: 6, capacidadeMaxima: 10, valorHospedeExtraPorNoiteCentavos: 0,
};
const CASA_DE_TESTE = {
  nome: "Casa do Lago", slug: "casa-do-lago", resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
  descricao: "## Sobre a casa\n\nUma casa de madeira espaçosa, com varanda de frente para o lago.", ordem: 10, destaque: false,
  capacidadeMaxima: 10, hospedesInclusos: 6, quartos: 3, banheiros: 2, camas: [{ tipo: "CASAL", quantidade: 1, ambiente: "Suíte" }],
  comodidades: ["LAGO"], localizacao: { enderecoPublico: "Zona rural, Município X - UF" },
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- corpo de resposta de teste
type Corpo = Record<string, any>;
const corpoDe = (r: { body?: string }): Corpo => JSON.parse(r.body ?? "{}") as Corpo;
const adm = (metodo: string, caminho: string, corpo?: unknown) =>
  handler(criarEvento(metodo, caminho, { headers: { authorization: "Bearer t" }, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) }));
const painel = async () => corpoDe(await adm("GET", "/api/admin/painel"));
const manual = (checkin: string, checkout: string) =>
  adm("POST", "/api/admin/reservas", { casaId: CASA, checkin, checkout, hospedes: 4, canal: "WHATSAPP", hospede: { nome: "João Souza", telefone: "(11) 98888-7777" } });

describe("dashboard (integração)", () => {
  afterAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
  });
  beforeEach(async () => {
    exigirAdmin.mockResolvedValue({ sub: "01HQADMINTESTE" });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(AGORA_ISO));
    await apagarTabela(clienteDynamoDB, TABELA);
    await criarTabela(clienteDynamoDB, TABELA);
    await documentoDb.send(
      new PutCommand({
        TableName: TABELA,
        Item: {
          ...chaveCasa(CASA), GSI1PK: "CASAS", GSI1SK: `0001#${CASA}`, casaId: CASA, ...CASA_DE_TESTE, status: "ATIVA",
          fotos: [], publicacaoPendente: false, tokenIcal: "t", versao: 1, criadoEm: AGORA_ISO, atualizadoEm: AGORA_ISO, atualizadoPor: "a",
        },
      }),
    );
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chavePrecos(CASA), casaId: CASA, ...PRECOS } }));
  });
  afterEach(() => vi.useRealTimers());

  it("sem movimento, chega inteiro e sem pendências", async () => {
    const r = await adm("GET", "/api/admin/painel");
    expect(r.statusCode).toBe(200);
    expect(r.headers).toMatchObject({ "cache-control": "no-store" });
    const corpo = corpoDe(r);
    expect(corpo.pendencias.dados).toEqual({ pedidos: [], filaParaAvisar: [], casasIncompletas: [] });
    expect(corpo.casasHoje.dados[0]).toMatchObject({ situacao: "LIVRE", pedidosAConfirmar: 0, naFila: 0 });
    expect(corpo.periodos.dados).toEqual([{ nome: "Finados", inicio: "2026-10-31", fim: "2026-11-02", casas: [{ casaId: CASA, casaNome: "Casa do Lago", noitesLivres: 3 }] }]);
  });

  it("reúne locação de hoje, pedido, fila, mês e procura", async () => {
    expect((await manual("2026-10-10", "2026-10-13")).statusCode).toBe(201);
    expect((await manual("2026-11-01", "2026-11-04")).statusCode).toBe(201);
    const pedido = { casaId: CASA, checkin: "2026-10-20", checkout: "2026-10-23", hospedes: 4, nome: "Maria Silva", email: "maria@exemplo.com", telefone: "(11) 99999-9999", aceiteTermos: true, canal: "SITE" };
    await publico(criarEvento("POST", "/api/solicitacoes", { body: JSON.stringify(pedido) }));
    const naFila = { ...pedido, nome: "Pedro Alves", email: "pedro@exemplo.com", aceiteAviso: true, aceitePrivacidade: true };
    await publico(criarEvento("POST", "/api/fila", { body: JSON.stringify(naFila) }));

    const corpo = await painel();
    expect(corpo.casasHoje.dados[0]).toMatchObject({ situacao: "ALUGADA", ate: "2026-10-13", pedidosAConfirmar: 1, naFila: 1, proxima: { checkin: "2026-11-01" } });
    expect(corpo.pendencias.dados.pedidos).toMatchObject([{ hospedeNome: "Maria Silva", expirada: false }]);
    expect(corpo.proximas.dados.map((l: Corpo) => l.checkin)).toEqual(["2026-10-10", "2026-11-01"]);
    expect(corpo.mesAtual.dados).toMatchObject({ mes: "2026-10", totalCombinadoCentavos: 175_000, casas: [{ noitesOcupadas: 3, noitesDoMes: 31 }] });
    expect(corpo.periodos.dados[0].casas[0].noitesLivres).toBe(1);
    expect(corpo.procura.dados.geral.porMes).toEqual([{ mes: "2026-10", noites: 9 }, { mes: "2026-11", noites: 3 }]);
  });

  it("um bloco com dado corrompido não derruba os outros", async () => {
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chavePrecos(CASA), casaId: CASA, diariaBaseCentavos: "errado" } }));
    const corpo = await painel();
    expect(corpo.periodos).toMatchObject({ dados: null });
    expect(corpo.mesAtual.dados).toBeDefined();
  });

  it("sem JWT responde 401", async () => {
    exigirAdmin.mockRejectedValue(new ErroHttp(401, "NAO_AUTENTICADO", "Entre novamente."));
    const r = await handler(criarEvento("GET", "/api/admin/painel"));
    expect(r.statusCode).toBe(401);
  });
});
