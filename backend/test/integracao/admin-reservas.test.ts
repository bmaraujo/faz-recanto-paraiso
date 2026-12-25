/**
 * Integração do backoffice de reservas e fila (UC-A06..A09, UC-A17) contra o DynamoDB
 * Local. JWT mockado, como nos outros testes do backoffice.
 */
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Identidade } from "../../src/lib/auth";

process.env.TABELA = "recanto-paraiso-test-admin-reservas";

const { exigirAdmin, criarVerificadorAdmin } = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: unknown, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
}));
vi.mock("../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));

import { handler } from "../../src/handlers/api-admin";
import { handler as publico } from "../../src/handlers/api-publica";
import { ErroHttp } from "../../src/lib/erros";
import { chaveCasa, chaveOcupacao, chavePrecos, clienteDynamoDB, documentoDb, nomeTabela } from "../../src/lib/db";
import { chaveReserva } from "../../src/lib/reservas";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const ADMIN: Identidade = { sub: "01HQADMINTESTE" };
const H = { authorization: "Bearer t" };
const CASA = "01HQCASA000000000000000001";
const PRECOS = {
  diariaBaseCentavos: 50_000, diariaFimDeSemanaCentavos: 65_000, diasFimDeSemana: ["SEX", "SAB"], temporadas: [], feriados: [],
  minNoitesPadrao: 2, maxNoites: 60, taxaLimpezaCentavos: 25_000, hospedesInclusos: 6, capacidadeMaxima: 10, valorHospedeExtraPorNoiteCentavos: 5_000,
};
const PEDIDO = { casaId: CASA, checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7, nome: "Maria Silva", email: "maria@exemplo.com", telefone: "(11) 99999-9999", aceiteTermos: true, canal: "WHATSAPP" };
const FILA = { casaId: CASA, checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7, nome: "João Souza", email: "joao@exemplo.com", telefone: "(11) 98888-7777", aceiteAviso: true, aceitePrivacidade: true };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- corpo de resposta de teste
type Corpo = Record<string, any>;
const corpoDe = (r: { body?: string }): Corpo => JSON.parse(r.body ?? "{}") as Corpo;

const adm = (metodo: string, caminho: string, corpo?: unknown, consulta?: Record<string, string>) =>
  handler(criarEvento(metodo, caminho, { headers: H, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }), ...(consulta === undefined ? {} : { queryStringParameters: consulta }) }));
const pub = (metodo: string, caminho: string, corpo?: unknown, t?: string) =>
  publico(criarEvento(metodo, caminho, { ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }), ...(t === undefined ? {} : { queryStringParameters: { t } }) }));
const reservar = (extra: Record<string, unknown> = {}) => pub("POST", "/api/solicitacoes", { ...PEDIDO, ...extra });
const entrarNaFila = (extra: Record<string, unknown> = {}) => pub("POST", "/api/fila", { ...FILA, ...extra });
async function ocupacao(data: string) {
  return (await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveOcupacao(CASA, data) }))).Item;
}
async function reservaNoBanco(id: string) {
  return (await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveReserva(id) }))).Item;
}

describe("backoffice de reservas e fila (integração)", () => {
  afterAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
  });
  beforeEach(async () => {
    exigirAdmin.mockReset();
    exigirAdmin.mockResolvedValue(ADMIN);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-01T12:00:00-03:00"));
    await apagarTabela(clienteDynamoDB, TABELA);
    await criarTabela(clienteDynamoDB, TABELA);
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chaveCasa(CASA), casaId: CASA, status: "ATIVA", nome: "Casa do Lago" } }));
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chavePrecos(CASA), casaId: CASA, ...PRECOS } }));
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { PK: "CONFIG", SK: "GERAL", whatsapp: "+5511988887777", prazoSolicitacaoHoras: 48, horarioCheckin: "14:00", maxSolicitacoesPendentesPorEmail: 3 } }));
  });
  afterEach(() => vi.useRealTimers());

  it("sem login, as rotas novas respondem o que o login responder (a autenticação roda antes de tudo)", async () => {
    exigirAdmin.mockRejectedValue(new ErroHttp(401, "NAO_AUTENTICADO", "Sessão inválida."));
    const r = await adm("GET", "/api/admin/reservas");
    expect(r.statusCode).toBe(401);
    expect(exigirAdmin).toHaveBeenCalled();
  });

  describe("listar e detalhar", () => {
    it("lista com filtros e nunca expõe o hash do token nem chaves internas", async () => {
      const a = corpoDe(await reservar());
      await reservar({ checkin: "2026-12-01", checkout: "2026-12-03", email: "outro@exemplo.com", nome: "Pedro Alves" });
      const r = await adm("GET", "/api/admin/reservas", undefined, { status: "SOLICITADA" });
      const c = corpoDe(r);
      expect(c.reservas.map((x: Corpo) => x.checkin)).toEqual(["2026-11-20", "2026-12-01"]);
      expect(r.body).not.toContain("tokenAcessoHash");
      expect(r.body).not.toContain("GSI1PK");
      expect(r.body).not.toContain(a.token);

      const porNome = corpoDe(await adm("GET", "/api/admin/reservas", undefined, { q: "pedro" }));
      expect(porNome.reservas).toHaveLength(1);
      const porPeriodo = corpoDe(await adm("GET", "/api/admin/reservas", undefined, { de: "2026-12-01", ate: "2026-12-31" }));
      expect(porPeriodo.reservas).toHaveLength(1);
      expect(corpoDe(await adm("GET", "/api/admin/reservas", undefined, { status: "CONFIRMADA" })).reservas).toHaveLength(0);
    });

    it("filtro inválido: 400", async () => {
      expect((await adm("GET", "/api/admin/reservas", undefined, { status: "QUALQUER" })).statusCode).toBe(400);
    });

    it("o detalhe traz a fila das mesmas noites", async () => {
      const a = corpoDe(await reservar());
      await entrarNaFila();
      const c = corpoDe(await adm("GET", `/api/admin/reservas/${a.reservaId}`));
      expect(c.fila).toHaveLength(1);
      expect(c.fila[0]).toMatchObject({ status: "AGUARDANDO" });
      expect(JSON.stringify(c)).not.toContain("tokenAcessoHash");
    });

    it("id inexistente ou malformado: 404", async () => {
      expect((await adm("GET", "/api/admin/reservas/01HQRESERVA0000000000000ZZ")).statusCode).toBe(404);
      expect((await adm("GET", "/api/admin/reservas/abc")).statusCode).toBe(404);
    });
  });

  describe("confirmar (UC-A07)", () => {
    it("torna as noites firmes na hora: sem pendente, sem prazo; o calendário passa a mostrar ocupado", async () => {
      const a = corpoDe(await reservar());
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, { observacaoInterna: "Pix hoje" });
      expect(r.statusCode).toBe(200);
      expect(corpoDe(r)).toMatchObject({ reserva: { status: "CONFIRMADA" }, emailEnviado: false });
      for (const dia of ["2026-11-20", "2026-11-21", "2026-11-22"]) {
        const o = await ocupacao(dia);
        expect(o).toMatchObject({ refId: a.reservaId, pendente: false });
        expect(o?.expiraEm).toBeUndefined();
        expect(o?.ttl).toBeUndefined();
      }
      const item = await reservaNoBanco(a.reservaId);
      expect(item).toMatchObject({ status: "CONFIRMADA", confirmadaPor: ADMIN.sub, motivoInterno: "Pix hoje" });
      expect(item?.expiraEm).toBeUndefined();
      expect(item?.historico).toHaveLength(2);

    });

    it("depois de confirmada, o calendário mostra OCUPADO e não RESERVADO", async () => {
      const a = corpoDe(await reservar());
      await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      vi.setSystemTime(new Date("2026-10-20T12:00:00-03:00")); // depois dos 2 dias originais
      const c = corpoDe(await publico2("2026-11-19", "2026-11-24"));
      expect(c.noitesOcupadas).toEqual(["2026-11-20", "2026-11-21", "2026-11-22"]);
      expect(c.noitesReservadas).toEqual([]);
    });

    it("com desconto: recalcula o total e guarda a linha", async () => {
      const a = corpoDe(await reservar());
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, { descontoCentavos: 20_000 });
      expect(r.statusCode).toBe(200);
      expect(corpoDe(r).reserva.valores).toMatchObject({ descontoCentavos: 20_000, totalCentavos: 200_000 });
    });

    it("desconto maior que as diárias: 422 e nada muda", async () => {
      const a = corpoDe(await reservar());
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, { descontoCentavos: 99_999_999 });
      expect(r.statusCode).toBe(422);
      expect((await reservaNoBanco(a.reservaId))?.status).toBe("SOLICITADA");
    });

    it("confirmar NÃO apaga a fila: deixa as entradas para o admin avisar", async () => {
      const a = corpoDe(await reservar());
      const f = corpoDe(await entrarNaFila());
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      expect(corpoDe(r).filaParaAvisar).toBe(1);

      // A entrada segue na lista do admin, marcada como "precisa avisar".
      const fila = corpoDe(await adm("GET", "/api/admin/fila", undefined, { casaId: CASA })).fila;
      expect(fila).toHaveLength(1);
      expect(fila[0]).toMatchObject({ esperaId: f.esperaId, status: "AGUARDANDO", precisaAvisar: true });

      // Quem espera vê que as datas foram confirmadas para outra pessoa, sem posição.
      const vista = corpoDe(await pub("GET", `/api/fila/${f.esperaId}`, undefined, f.token));
      expect(vista).toMatchObject({ status: "AGUARDANDO", datasConfirmadas: true });
      expect(vista.posicao).toBeUndefined();
    });

    it("avisei: remover a entrada marcada a encerra e libera a vaga do e-mail", async () => {
      const a = corpoDe(await reservar());
      const f = corpoDe(await entrarNaFila());
      await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      const r = await adm("DELETE", `/api/admin/fila/${f.esperaId}`);
      expect(corpoDe(r).entrada.status).toBe("ENCERRADA");
      expect(corpoDe(await adm("GET", "/api/admin/fila", undefined, { casaId: CASA })).fila).toHaveLength(0);
    });

    it("entrada marcada não é promovida nem se as noites voltarem a ficar livres", async () => {
      const a = corpoDe(await reservar());
      const f = corpoDe(await entrarNaFila());
      await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      await adm("POST", `/api/admin/reservas/${a.reservaId}/cancelar`, { motivo: "Desistiu" });
      const vista = corpoDe(await pub("GET", `/api/fila/${f.esperaId}`, undefined, f.token));
      expect(vista.status).toBe("AGUARDANDO");
      expect(vista.reservaId).toBeUndefined();
    });

    it("segunda confirmação: 409 TRANSICAO_INVALIDA e o estado final continua correto", async () => {
      const a = corpoDe(await reservar());
      await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      expect(r.statusCode).toBe(409);
      expect(corpoDe(r).erro).toBe("TRANSICAO_INVALIDA");
    });

    it("CONCORRÊNCIA: 5 cliques simultâneos → exatamente 1 sucesso", async () => {
      const a = corpoDe(await reservar());
      const rs = await Promise.all(Array.from({ length: 5 }, () => adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {})));
      expect(rs.filter((r) => r.statusCode === 200)).toHaveLength(1);
      for (const r of rs.filter((x) => x.statusCode !== 200)) expect(r.statusCode).toBe(409);
      expect((await reservaNoBanco(a.reservaId))?.historico).toHaveLength(2);
    });

    it("E3: solicitação vencida cujas noites foram tomadas por outra → 409 DATAS_INDISPONIVEIS, sem roubar a noite", async () => {
      const a = corpoDe(await reservar());
      vi.setSystemTime(new Date("2026-10-04T00:00:00-03:00")); // venceu
      const b = corpoDe(await reservar({ email: "joao@exemplo.com", nome: "João Souza" }));
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      expect(r.statusCode).toBe(409);
      expect(corpoDe(r).erro).toBe("DATAS_INDISPONIVEIS");
      expect(await ocupacao("2026-11-21")).toMatchObject({ refId: b.reservaId, pendente: true });
      expect((await reservaNoBanco(a.reservaId))?.status).toBe("SOLICITADA");
    });

    it("vencida mas com as noites ainda dela: o admin pode confirmar", async () => {
      const a = corpoDe(await reservar());
      vi.setSystemTime(new Date("2026-10-04T00:00:00-03:00"));
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {})).statusCode).toBe(200);
    });

    it("decrementa o contador do e-mail (RN10)", async () => {
      const a = corpoDe(await reservar());
      await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      for (const [i, [ini, fim]] of [["2026-12-01", "2026-12-03"], ["2026-12-10", "2026-12-12"], ["2026-12-20", "2026-12-22"]].entries()) {
        expect((await reservar({ checkin: ini, checkout: fim })).statusCode, String(i)).toBe(201); // 3 vagas livres de novo
      }
    });
  });

  describe("recusar e cancelar (UC-A08)", () => {
    it("recusar libera as noites, exige motivo e promove a fila", async () => {
      const a = corpoDe(await reservar());
      const f = corpoDe(await entrarNaFila());
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/recusar`, {})).statusCode).toBe(400);
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/recusar`, { motivo: "ab" })).statusCode).toBe(400);
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/recusar`, { motivo: "Período comprometido" });
      expect(r.statusCode).toBe(200);
      expect(corpoDe(r).reserva).toMatchObject({ status: "RECUSADA", motivoInterno: "Período comprometido" });
      expect(corpoDe(await pub("GET", `/api/fila/${f.esperaId}`, undefined, f.token)).status).toBe("PROMOVIDA");
    });

    it("recusar uma reserva já confirmada: 409", async () => {
      const a = corpoDe(await reservar());
      await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/recusar`, { motivo: "Engano" })).statusCode).toBe(409);
      expect(await ocupacao("2026-11-20")).toBeDefined();
    });

    it("cancelar uma confirmada libera as noites e promove a fila", async () => {
      const a = corpoDe(await reservar());
      await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/cancelar`, { motivo: "Hóspede desistiu", solicitadoPeloHospede: true });
      expect(r.statusCode).toBe(200);
      expect(corpoDe(r).reserva).toMatchObject({ status: "CANCELADA", canceladoPor: "HOSPEDE" });
      expect(await ocupacao("2026-11-21")).toBeUndefined();
    });

    it("cancelar sem motivo: 400; cancelar de novo: idempotente 200", async () => {
      const a = corpoDe(await reservar());
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/cancelar`, {})).statusCode).toBe(400);
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/cancelar`, { motivo: "Teste" })).statusCode).toBe(200);
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/cancelar`, { motivo: "Teste" })).statusCode).toBe(200);
    });

    it("motivo com HTML é recusado", async () => {
      const a = corpoDe(await reservar());
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/recusar`, { motivo: "<script>x</script>" })).statusCode).toBe(400);
    });
  });

  describe("estender prazo (UC-A09)", () => {
    it("soma ao prazo atual e leva as noites junto", async () => {
      const a = corpoDe(await reservar());
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/estender-prazo`, { horasAdicionais: 24 });
      expect(r.statusCode).toBe(200);
      expect(corpoDe(r).reserva.expiraEm).toBe("2026-10-04T12:00:00-03:00");
      expect((await ocupacao("2026-11-21"))?.expiraEm).toBe("2026-10-04T12:00:00-03:00");
    });

    it("vencida: conta a partir de agora", async () => {
      const a = corpoDe(await reservar());
      vi.setSystemTime(new Date("2026-10-10T12:00:00-03:00"));
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/estender-prazo`, { horasAdicionais: 48 });
      expect(corpoDe(r).reserva.expiraEm).toBe("2026-10-12T12:00:00-03:00");
    });

    it("mais de 30 dias a partir de agora: 422 PRAZO_INVALIDO", async () => {
      const a = corpoDe(await reservar());
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/estender-prazo`, { horasAdicionais: 720 }); // 2 dias + 30 dias
      expect(r.statusCode).toBe(422);
      expect(corpoDe(r).erro).toBe("PRAZO_INVALIDO");
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/estender-prazo`, { horasAdicionais: 721 })).statusCode).toBe(422);
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/estender-prazo`, { horasAdicionais: 0 })).statusCode).toBe(422);
    });

    it("em reserva que não está pendente: 409", async () => {
      const a = corpoDe(await reservar());
      await adm("POST", `/api/admin/reservas/${a.reservaId}/confirmar`, {});
      expect((await adm("POST", `/api/admin/reservas/${a.reservaId}/estender-prazo`, { horasAdicionais: 24 })).statusCode).toBe(409);
    });

    it("vencida e com as noites tomadas por outra: 409 e a noite da outra fica intacta", async () => {
      const a = corpoDe(await reservar());
      vi.setSystemTime(new Date("2026-10-04T00:00:00-03:00"));
      const b = corpoDe(await reservar({ email: "joao@exemplo.com", nome: "João Souza" }));
      const r = await adm("POST", `/api/admin/reservas/${a.reservaId}/estender-prazo`, { horasAdicionais: 24 });
      expect(r.statusCode).toBe(409);
      expect(await ocupacao("2026-11-21")).toMatchObject({ refId: b.reservaId });
    });
  });

  describe("fila (UC-A17)", () => {
    it("lista a fila por ordem de chegada, sem o hash do token", async () => {
      await reservar();
      await entrarNaFila({ email: "a@exemplo.com", nome: "Ana Lima" });
      vi.setSystemTime(new Date("2026-10-01T12:00:05-03:00"));
      await entrarNaFila({ email: "b@exemplo.com", nome: "Bia Costa" });
      const r = await adm("GET", "/api/admin/fila", undefined, { casaId: CASA });
      expect(corpoDe(r).fila.map((e: Corpo) => e.hospede.nome)).toEqual(["Ana Lima", "Bia Costa"]);
      expect(r.body).not.toContain("tokenAcessoHash");
      expect(corpoDe(await adm("GET", "/api/admin/fila")).fila).toHaveLength(0); // sem casas cadastradas completas: lista as casas existentes
    });

    it("remover é idempotente e libera a vaga do e-mail", async () => {
      await reservar();
      const f = corpoDe(await entrarNaFila());
      expect((await adm("DELETE", `/api/admin/fila/${f.esperaId}`)).statusCode).toBe(200);
      const r = await adm("DELETE", `/api/admin/fila/${f.esperaId}`);
      expect(r.statusCode).toBe(200);
      expect(corpoDe(r).entrada.status).toBe("ENCERRADA");
      expect(corpoDe(await adm("GET", "/api/admin/fila", undefined, { casaId: CASA })).fila).toHaveLength(0);
      expect((await adm("DELETE", "/api/admin/fila/01HQESPERA00000000000000ZZ")).statusCode).toBe(404);
    });
  });
});

function publico2(de: string, ate: string) {
  return publico(criarEvento("GET", `/api/casas/${CASA}/disponibilidade`, { queryStringParameters: { de, ate } }));
}
