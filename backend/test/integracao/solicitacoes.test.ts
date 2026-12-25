/**
 * Integração das solicitações de reserva (UC-P04, UC-P06, UC-P07, ADR-014) contra o
 * DynamoDB Local: criação atômica, concorrência, três estados e cancelamento.
 */
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.TABELA = "recanto-paraiso-test-solicitacoes";

import { handler } from "../../src/handlers/api-publica";
import { chaveCasa, chaveOcupacao, chavePrecos, clienteDynamoDB, documentoDb, nomeTabela } from "../../src/lib/db";
import { chaveAntiabuso } from "../../src/lib/reservas";
import { hashDoEmail } from "../../src/lib/token";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
const CASA = "01HQCASA000000000000000001";

const PRECOS = {
  diariaBaseCentavos: 50_000,
  diariaFimDeSemanaCentavos: 65_000,
  diasFimDeSemana: ["SEX", "SAB"],
  temporadas: [],
  feriados: [],
  minNoitesPadrao: 2,
  maxNoites: 60,
  taxaLimpezaCentavos: 25_000,
  hospedesInclusos: 6,
  capacidadeMaxima: 10,
  valorHospedeExtraPorNoiteCentavos: 5_000,
};

const PEDIDO = {
  casaId: CASA,
  checkin: "2026-11-20",
  checkout: "2026-11-23",
  hospedes: 7,
  nome: "Maria Silva",
  email: "maria@exemplo.com",
  telefone: "(11) 99999-9999",
  aceiteTermos: true,
  canal: "WHATSAPP",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- corpo de resposta de teste
type Corpo = Record<string, any>;
const corpoDe = (r: { body?: string }): Corpo => JSON.parse(r.body ?? "{}") as Corpo;

function enviar(pedido: Record<string, unknown>) {
  return handler(criarEvento("POST", "/api/solicitacoes", { body: JSON.stringify(pedido) }));
}
function consultar(id: string, token: string) {
  return handler(criarEvento("GET", `/api/solicitacoes/${id}`, { queryStringParameters: { t: token } }));
}
function cancelar(id: string, token: string) {
  return handler(criarEvento("POST", `/api/solicitacoes/${id}/cancelar`, { queryStringParameters: { t: token } }));
}
function disponibilidade(de: string, ate: string) {
  return handler(criarEvento("GET", `/api/casas/${CASA}/disponibilidade`, { queryStringParameters: { de, ate } }));
}
async function ocupacao(data: string) {
  const r = await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveOcupacao(CASA, data) }));
  return r.Item;
}
async function pendentesDe(email: string) {
  const r = await documentoDb.send(new GetCommand({ TableName: TABELA, Key: chaveAntiabuso(hashDoEmail(email)) }));
  return (r.Item?.pendentes as number | undefined) ?? 0;
}

describe("solicitações de reserva (integração)", () => {
  beforeAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
    await criarTabela(clienteDynamoDB, TABELA);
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
    await documentoDb.send(
      new PutCommand({ TableName: TABELA, Item: { PK: "CONFIG", SK: "GERAL", whatsapp: "+5511988887777", prazoSolicitacaoHoras: 48, horarioCheckin: "14:00", maxSolicitacoesPendentesPorEmail: 3 } }),
    );
  });
  afterEach(() => vi.useRealTimers());

  it("cria a pré-reserva: 1 reserva, 3 noites pendentes, contador em 1, link do WhatsApp com o código", async () => {
    const r = await enviar(PEDIDO);
    expect(r.statusCode).toBe(201);
    const c = corpoDe(r);
    expect(c).toMatchObject({ status: "SOLICITADA", valores: { totalCentavos: 220_000 } });
    expect(c.token).toHaveLength(43);
    expect(c.expiraEm).toBe("2026-10-03T12:00:00-03:00");
    expect(c.whatsappUrl).toContain("https://wa.me/5511988887777?text=");
    expect(decodeURIComponent(c.whatsappUrl)).toContain(`Código: ${c.codigo}`);
    expect(decodeURIComponent(c.whatsappUrl)).not.toContain(c.token);

    for (const dia of ["2026-11-20", "2026-11-21", "2026-11-22"]) {
      expect(await ocupacao(dia)).toMatchObject({ refId: c.reservaId, pendente: true, expiraEm: c.expiraEm });
    }
    expect(await ocupacao("2026-11-23")).toBeUndefined();
    expect(await pendentesDe("maria@exemplo.com")).toBe(1);
  });

  it("não guarda o token, só o hash", async () => {
    const c = corpoDe(await enviar(PEDIDO));
    const r = await documentoDb.send(new GetCommand({ TableName: TABELA, Key: { PK: `RESERVA#${c.reservaId}`, SK: "META" } }));
    expect(JSON.stringify(r.Item)).not.toContain(c.token);
    expect(r.Item?.tokenAcessoHash).toHaveLength(64);
  });

  it("o canal SITE não devolve link do WhatsApp", async () => {
    const c = corpoDe(await enviar({ ...PEDIDO, canal: "SITE" }));
    expect(c.whatsappUrl).toBeUndefined();
  });

  it("sem número de WhatsApp configurado, a reserva sai mas sem link", async () => {
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { PK: "CONFIG", SK: "GERAL", whatsapp: "", prazoSolicitacaoHoras: 48, horarioCheckin: "14:00", maxSolicitacoesPendentesPorEmail: 3 } }));
    const r = await enviar(PEDIDO);
    expect(r.statusCode).toBe(201);
    expect(corpoDe(r).whatsappUrl).toBeUndefined();
  });

  it("o prazo é cortado 12 h antes do check-in (20/11 às 14h → teto 20/11 às 02h)", async () => {
    vi.setSystemTime(new Date("2026-11-19T20:00:00-03:00")); // +48 h passaria do teto
    const r = await enviar(PEDIDO);
    expect(r.statusCode).toBe(201);
    expect(corpoDe(r).expiraEm).toBe("2026-11-20T02:00:00-03:00");
  });

  it("com o teto já vencido não há prazo possível: 422 PRAZO_INDISPONIVEL", async () => {
    vi.setSystemTime(new Date("2026-11-20T03:00:00-03:00"));
    const r = await enviar(PEDIDO);
    // Se a antecedência mínima da fazenda for maior, ela responde primeiro; em ambos os casos é 422 e nada é reservado.
    expect(r.statusCode).toBe(422);
    expect(await ocupacao("2026-11-20")).toBeUndefined();
  });

  it("três estados: pendente aparece em noitesReservadas, não em noitesOcupadas", async () => {
    await enviar(PEDIDO);
    const c = corpoDe(await disponibilidade("2026-11-19", "2026-11-24"));
    expect(c.noitesReservadas).toEqual(["2026-11-20", "2026-11-21", "2026-11-22"]);
    expect(c.noitesOcupadas).toEqual([]);
  });

  it("depois de vencida, a pendência some das duas listas", async () => {
    await enviar(PEDIDO);
    vi.setSystemTime(new Date("2026-10-03T12:00:01-03:00"));
    const c = corpoDe(await disponibilidade("2026-11-19", "2026-11-24"));
    expect(c.noitesReservadas).toEqual([]);
    expect(c.noitesOcupadas).toEqual([]);
  });

  it("noite já reservada: 409 com as noites reservadas e a indicação de que cabe fila; nada é gravado", async () => {
    await enviar(PEDIDO);
    const r = await enviar({ ...PEDIDO, nome: "João Souza", email: "joao@exemplo.com" });
    expect(r.statusCode).toBe(409);
    expect(corpoDe(r)).toMatchObject({
      erro: "DATAS_INDISPONIVEIS",
      detalhes: { noitesReservadas: ["2026-11-20", "2026-11-21", "2026-11-22"], noitesOcupadas: [], podeEntrarNaFila: true },
    });
    expect(await pendentesDe("joao@exemplo.com")).toBe(0);
  });

  it("noite ocupada de forma firme: 409 sem fila", async () => {
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chaveOcupacao(CASA, "2026-11-21"), casaId: CASA, data: "2026-11-21", tipo: "BLOQUEIO", refId: "x" } }));
    const r = await enviar(PEDIDO);
    expect(r.statusCode).toBe(409);
    expect(corpoDe(r).detalhes).toMatchObject({ noitesOcupadas: ["2026-11-21"], podeEntrarNaFila: false });
    expect(await ocupacao("2026-11-20")).toBeUndefined(); // tudo ou nada
  });

  it("sobrepor uma pendência vencida é permitido (R4) e a noite passa ao novo dono", async () => {
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chaveOcupacao(CASA, "2026-11-20"), casaId: CASA, data: "2026-11-20", tipo: "RESERVA", refId: "antiga", pendente: true, expiraEm: "2026-09-01T00:00:00-03:00" } }));
    const r = await enviar(PEDIDO);
    expect(r.statusCode).toBe(201);
    expect(await ocupacao("2026-11-20")).toMatchObject({ refId: corpoDe(r).reservaId });
  });

  it("CONCORRÊNCIA: 8 pedidos simultâneos para as mesmas noites → exatamente 1 vence", async () => {
    const respostas = await Promise.all(
      Array.from({ length: 8 }, (_, i) => enviar({ ...PEDIDO, nome: `Pessoa Número${String(i)}`, email: `p${String(i)}@exemplo.com` })),
    );
    const criadas = respostas.filter((r) => r.statusCode === 201);
    expect(criadas).toHaveLength(1);
    for (const r of respostas.filter((x) => x.statusCode !== 201)) expect([409]).toContain(r.statusCode);
    const dono = corpoDe(criadas[0] as { body?: string }).reservaId;
    for (const dia of ["2026-11-20", "2026-11-21", "2026-11-22"]) expect(await ocupacao(dia)).toMatchObject({ refId: dono });
  });

  it("CONCORRÊNCIA: períodos que se sobrepõem em parte nunca deixam noites de dois donos misturadas", async () => {
    const respostas = await Promise.all([
      enviar({ ...PEDIDO, checkin: "2026-11-20", checkout: "2026-11-23", email: "a@exemplo.com" }),
      enviar({ ...PEDIDO, checkin: "2026-11-22", checkout: "2026-11-25", email: "b@exemplo.com" }),
    ]);
    expect(respostas.filter((r) => r.statusCode === 201)).toHaveLength(1);
  });

  it("limite por e-mail: a 4ª pendente é recusada com 429 e nada é gravado", async () => {
    for (const [i, dia] of ["2026-11-20", "2026-12-01", "2026-12-10"].entries()) {
      const fim = dia.replace(/..$/, (d) => String(Number(d) + 2).padStart(2, "0"));
      expect((await enviar({ ...PEDIDO, checkin: dia, checkout: fim })).statusCode, String(i)).toBe(201);
    }
    const r = await enviar({ ...PEDIDO, checkin: "2026-12-20", checkout: "2026-12-22" });
    expect(r.statusCode).toBe(429);
    expect(await ocupacao("2026-12-20")).toBeUndefined();
    expect(await pendentesDe("maria@exemplo.com")).toBe(3);
  });

  it("três pedidos vencidos e nunca processados não travam o e-mail", async () => {
    for (const [ini, fim] of [["2026-11-20", "2026-11-22"], ["2026-12-01", "2026-12-03"], ["2026-12-10", "2026-12-12"]]) {
      expect((await enviar({ ...PEDIDO, checkin: ini, checkout: fim })).statusCode).toBe(201);
    }
    expect((await enviar({ ...PEDIDO, checkin: "2026-12-20", checkout: "2026-12-22" })).statusCode).toBe(429);
    vi.setSystemTime(new Date("2026-10-05T12:00:00-03:00")); // todos venceram (48 h)
    expect((await enviar({ ...PEDIDO, checkin: "2026-12-20", checkout: "2026-12-22" })).statusCode).toBe(201);
    expect(await pendentesDe("maria@exemplo.com")).toBe(1);
  });

  it("e-mails com caixa diferente contam como o mesmo (normalizado)", async () => {
    await enviar(PEDIDO);
    await enviar({ ...PEDIDO, email: "MARIA@exemplo.com", checkin: "2026-12-01", checkout: "2026-12-03" });
    expect(await pendentesDe("maria@exemplo.com")).toBe(2);
  });

  it("honeypot preenchido: responde 201 falso e não grava nada", async () => {
    const r = await enviar({ ...PEDIDO, _hp: "robo" });
    expect(r.statusCode).toBe(201);
    expect(await ocupacao("2026-11-20")).toBeUndefined();
  });

  it("formulário rápido demais: tratado como robô", async () => {
    const r = await enviar({ ...PEDIDO, _t: 200 });
    expect(r.statusCode).toBe(201);
    expect(await ocupacao("2026-11-20")).toBeUndefined();
  });

  it("valor enviado pelo navegador é ignorado: a cotação é do servidor", async () => {
    const r = await enviar({ ...PEDIDO, valores: { totalCentavos: 1 }, totalCentavos: 1 });
    expect(corpoDe(r).valores.totalCentavos).toBe(220_000);
  });

  it.each([
    ["casa inexistente", { casaId: "01HQCASA0000000000000000ZZ" }, 404],
    ["entrada inválida", { email: "x" }, 400],
    ["sem aceite", { aceiteTermos: false }, 400],
    ["abaixo do mínimo de noites", { checkout: "2026-11-21" }, 422],
    ["além da capacidade", { hospedes: 11 }, 422],
  ])("%s", async (_n, troca, status) => {
    const r = await enviar({ ...PEDIDO, ...troca });
    expect(r.statusCode).toBe(status);
    expect(await ocupacao("2026-11-20")).toBeUndefined();
  });

  it("casa em rascunho não aceita solicitação", async () => {
    await documentoDb.send(new PutCommand({ TableName: TABELA, Item: { ...chaveCasa(CASA), casaId: CASA, status: "RASCUNHO", nome: "X" } }));
    expect((await enviar(PEDIDO)).statusCode).toBe(404);
  });

  describe("consulta e cancelamento pelo token", () => {
    it("consulta devolve o estado sem nenhum dado de outra pessoa nem o hash", async () => {
      const c = corpoDe(await enviar(PEDIDO));
      const r = await consultar(c.reservaId, c.token);
      expect(r.statusCode).toBe(200);
      expect(corpoDe(r)).toMatchObject({ status: "SOLICITADA", casaNome: "Casa do Lago", codigo: c.codigo });
      expect(r.body).not.toContain("tokenAcessoHash");
      expect(r.body).not.toContain("maria@exemplo.com");
      expect(r.headers?.["cache-control"]).toBe("no-store");
    });

    it("token errado, ausente ou de outra reserva → mesmo 404", async () => {
      const a = corpoDe(await enviar(PEDIDO));
      const b = corpoDe(await enviar({ ...PEDIDO, checkin: "2026-12-01", checkout: "2026-12-03" }));
      const erradas = [await consultar(a.reservaId, "x".repeat(43)), await consultar(a.reservaId, b.token), await consultar("não-é-ulid", a.token), await consultar("01HQRESERVA0000000000000ZZ", a.token)];
      for (const r of erradas) expect(r.statusCode).toBe(404);
      expect(new Set(erradas.map((r) => r.body)).size).toBe(1);
      expect((await cancelar(a.reservaId, b.token)).statusCode).toBe(404);
    });

    it("pendência vencida e ainda não processada é mostrada como EXPIRADA", async () => {
      const c = corpoDe(await enviar(PEDIDO));
      vi.setSystemTime(new Date("2026-10-04T00:00:00-03:00"));
      expect(corpoDe(await consultar(c.reservaId, c.token)).status).toBe("EXPIRADA");
    });

    it("cancelar libera as noites, decrementa o contador e é idempotente", async () => {
      const c = corpoDe(await enviar(PEDIDO));
      const r = await cancelar(c.reservaId, c.token);
      expect(r.statusCode).toBe(200);
      expect(corpoDe(r).status).toBe("CANCELADA");
      for (const dia of ["2026-11-20", "2026-11-21", "2026-11-22"]) expect(await ocupacao(dia)).toBeUndefined();
      expect(await pendentesDe("maria@exemplo.com")).toBe(0);

      const de_novo = await cancelar(c.reservaId, c.token);
      expect(de_novo.statusCode).toBe(200);
      expect(corpoDe(de_novo).status).toBe("CANCELADA");
      expect(await pendentesDe("maria@exemplo.com")).toBe(0); // não decrementa duas vezes
    });

    it("depois de cancelar, outra pessoa consegue as mesmas datas", async () => {
      const c = corpoDe(await enviar(PEDIDO));
      await cancelar(c.reservaId, c.token);
      expect((await enviar({ ...PEDIDO, email: "joao@exemplo.com" })).statusCode).toBe(201);
    });

    it("cancelar não apaga uma noite que já é de outra reserva (UC-P06 E6)", async () => {
      const c = corpoDe(await enviar(PEDIDO));
      vi.setSystemTime(new Date("2026-10-04T00:00:00-03:00")); // vence a primeira
      const outro = corpoDe(await enviar({ ...PEDIDO, email: "joao@exemplo.com" }));
      expect((await cancelar(c.reservaId, c.token)).statusCode).toBe(200);
      for (const dia of ["2026-11-20", "2026-11-21", "2026-11-22"]) expect(await ocupacao(dia)).toMatchObject({ refId: outro.reservaId });
    });

    it("reserva confirmada não é cancelável pelo hóspede (409 TRANSICAO_INVALIDA)", async () => {
      const c = corpoDe(await enviar(PEDIDO));
      await documentoDb.send(
        new PutCommand({ TableName: TABELA, Item: { ...(await documentoDb.send(new GetCommand({ TableName: TABELA, Key: { PK: `RESERVA#${c.reservaId}`, SK: "META" } }))).Item, status: "CONFIRMADA" } }),
      );
      const r = await cancelar(c.reservaId, c.token);
      expect(r.statusCode).toBe(409);
      expect(corpoDe(r).erro).toBe("TRANSICAO_INVALIDA");
      expect(await ocupacao("2026-11-20")).toBeDefined();
    });
  });
});
