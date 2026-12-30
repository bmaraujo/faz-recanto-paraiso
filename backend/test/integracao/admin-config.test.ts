/** Configuração geral (UC-A13) contra o DynamoDB Local. JWT mockado. */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Identidade } from "../../src/lib/auth";

process.env.TABELA = "recanto-paraiso-test-admin-config";

const { exigirAdmin, criarVerificadorAdmin } = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: unknown, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
}));
vi.mock("../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));

import { handler } from "../../src/handlers/api-admin";
import { handler as publico } from "../../src/handlers/api-publica";
import { clienteDynamoDB, nomeTabela, obterConfigGeral } from "../../src/lib/db";
import { apagarTabela, criarTabela } from "../esquema";
import { criarEvento } from "../evento-teste";

const TABELA = nomeTabela();
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- corpo de resposta de teste
type Corpo = Record<string, any>;
const corpoDe = (r: { body?: string }): Corpo => JSON.parse(r.body ?? "{}") as Corpo;
const adm = (metodo: string, corpo?: unknown) =>
  handler(criarEvento(metodo, "/api/admin/config", { headers: { authorization: "Bearer t" }, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }) }));
const lerAtual = async (): Promise<Corpo> => corpoDe(await adm("GET"));
const salvar = async (mudancas: Record<string, unknown>) => {
  const atual = await lerAtual();
  return adm("PUT", { ...atual.config, versao: atual.versao, ...mudancas });
};

describe("configuração geral (integração)", () => {
  afterAll(async () => {
    await apagarTabela(clienteDynamoDB, TABELA);
  });
  beforeEach(async () => {
    exigirAdmin.mockResolvedValue({ sub: "01HQADMINTESTE" });
    await apagarTabela(clienteDynamoDB, TABELA);
    await criarTabela(clienteDynamoDB, TABELA);
  });

  it("antes de salvar, devolve os padrões na versão 0", async () => {
    const atual = await lerAtual();
    expect(atual.versao).toBe(0);
    expect(atual.config).toMatchObject({ prazoSolicitacaoHoras: 48 });
    expect(atual.config).not.toHaveProperty("faq");
  });

  it("salva, normaliza o WhatsApp e avança a versão", async () => {
    const r = await salvar({ whatsapp: "(11) 99999-9999", prazoSolicitacaoHoras: 72 });
    expect(r.statusCode).toBe(200);
    expect(corpoDe(r)).toMatchObject({ versao: 1, config: { whatsapp: "+5511999999999" } });
    expect((await obterConfigGeral()).prazoSolicitacaoHoras).toBe(72);
    expect(corpoDe(await salvar({ nomeFazenda: "Recanto" })).versao).toBe(2);
  });

  it("recusa salvar por cima de uma versão antiga", async () => {
    const antiga = await lerAtual();
    await salvar({ prazoSolicitacaoHoras: 72 });
    const r = await adm("PUT", { ...antiga.config, versao: antiga.versao });
    expect([r.statusCode, corpoDe(r).erro]).toEqual([409, "CONFLITO_VERSAO"]);
  });

  it.each([
    ["prazo zero", { prazoSolicitacaoHoras: 0 }, "prazoSolicitacaoHoras"],
    ["WhatsApp inválido", { whatsapp: "abc" }, "whatsapp"],
    ["e-mail inválido", { emailContato: "nao-e-email" }, "emailContato"],
    ["faixas em ordem crescente", { faixasCancelamento: [{ diasMinimos: 0, percentualDevolucao: 0 }, { diasMinimos: 30, percentualDevolucao: 100 }] }, "faixasCancelamento"],
    ["última faixa acima de zero", { faixasCancelamento: [{ diasMinimos: 5, percentualDevolucao: 0 }] }, "faixasCancelamento"],
  ])("recusa %s", async (_caso, mudanca, campo) => {
    const r = await salvar(mudanca);
    expect(r.statusCode).toBe(422);
    expect(corpoDe(r).detalhes.erros[0].campo).toBe(campo);
  });

  it("o texto salvo sai no site em HTML sem script, e os campos privados não saem", async () => {
    await salvar({ textoPrivacidade: "## Oi\n\n<script>alert(1)</script>", emailAdmin: "a@exemplo.com" });
    const corpo = corpoDe(await publico(criarEvento("GET", "/api/config-publica")));
    expect(corpo.privacidadeHtml).toContain("<h2>Oi</h2>");
    expect(corpo.privacidadeHtml).not.toContain("<script");
    expect(corpo).not.toHaveProperty("emailAdmin");
    expect(corpo).not.toHaveProperty("versao");
  });
});
