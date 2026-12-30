// @vitest-environment happy-dom
/** Tela de configuração (UC-A13), páginas legais e regras do formulário. */
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";
import { TextoLegal } from "../src/components/publico/TextoLegal";
import { analisarConfig, formularioDaConfig } from "../src/lib/admin/formularioConfig";
import { reiniciarCacheDaConfig } from "../src/lib/api";

import { botao, esperar, guardarSessaoDeAdmin, json, simularRede } from "./apoio-admin";

const CONFIG = {
  nomeFazenda: "Recanto", whatsapp: "+5511999999999", emailContato: "a@exemplo.com", emailAdmin: "", emailRemetente: "", emailResponder: "",
  prazoSolicitacaoHoras: 48, antecedenciaMinimaDias: 1, janelaReservaMeses: 12, maxSolicitacoesPendentesPorEmail: 3,
  horarioCheckin: "14:00", horarioCheckout: "12:00", faixasCancelamento: [], devolveTaxaLimpeza: false,
  textoCancelamento: "", textoPrivacidade: "Privacidade", textoTermos: "Termos",
};

let raiz: HTMLElement;
const texto = () => raiz.textContent ?? "";

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  reiniciarCacheDaConfig();
  raiz = document.createElement("div");
  document.body.append(raiz);
});
afterEach(() => {
  render(null, raiz);
  raiz.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("formulário de configuração", () => {
  it("campo numérico vazio aponta o campo", () => {
    const r = analisarConfig({ ...formularioDaConfig(CONFIG), prazoSolicitacaoHoras: "" }, 0);
    expect(r.ok ? {} : r.erros).toHaveProperty("prazoSolicitacaoHoras");
  });

  it("monta a entrada com números e a versão lida", () => {
    const r = analisarConfig(formularioDaConfig(CONFIG), 3);
    expect(r).toMatchObject({ ok: true, entrada: { prazoSolicitacaoHoras: 48, versao: 3 } });
  });
});

describe("tela de configuração", () => {
  it("salva o que foi mudado", async () => {
    guardarSessaoDeAdmin();
    vi.spyOn(window.location, "assign").mockImplementation(vi.fn() as never);
    const chamadas = simularRede([
      (c) => {
        if (c.caminho !== "/api/admin/config") return undefined;
        return json({ config: CONFIG, versao: c.metodo === "PUT" ? 2 : 1, avisos: [] });
      },
    ]);
    window.history.replaceState(null, "", "/admin/config");
    render(h(AppAdmin, {}), raiz);
    await esperar(() => raiz.querySelector("#campo-config-prazoSolicitacaoHoras") !== null, () => texto());

    const prazo = raiz.querySelector<HTMLInputElement>("#campo-config-prazoSolicitacaoHoras") as HTMLInputElement;
    prazo.value = "72";
    prazo.dispatchEvent(new Event("input", { bubbles: true }));
    await esperar(() => prazo.value === "72", () => texto());
    botao(raiz, "Salvar").click();
    await esperar(() => texto().includes("Configuração salva."), () => texto());

    expect(chamadas.find((c) => c.metodo === "PUT")?.corpo).toMatchObject({ prazoSolicitacaoHoras: 72, versao: 1 });
  });
});

describe("páginas legais", () => {
  it("mostra o HTML convertido pelo servidor", async () => {
    simularRede([(c) => (c.caminho === "/api/config-publica" ? json({ privacidadeHtml: "<h2>Seus dados</h2>" }) : undefined)]);
    render(h(TextoLegal, { pagina: "privacidade" }), raiz);
    await esperar(() => raiz.querySelector("h2") !== null, () => texto());
    expect(texto()).toContain("Seus dados");
  });

  it("avisa quando o texto ainda não foi publicado", async () => {
    simularRede([(c) => (c.caminho === "/api/config-publica" ? json({}) : undefined)]);
    render(h(TextoLegal, { pagina: "cancelamento" }), raiz);
    await esperar(() => texto().includes("ainda não foi publicado"), () => texto());
  });
});
