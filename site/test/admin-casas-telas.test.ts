// @vitest-environment happy-dom
/**
 * As telas de casas do backoffice (UC-A02): a lista com suas ações e o formulário de criar/editar,
 * contra uma API falsa. As regras (validação, mensagens, rascunho) têm testes próprios; aqui se
 * confere que a tela as usa e que cada erro do contrato (E1–E9) chega ao admin de forma clara.
 */
import type { Casa, ResumoAdminDaCasa } from "@recanto/shared";
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";
import { formularioDaCasa } from "../src/lib/admin/formularioCasa";
import { lerRascunho, salvarRascunho } from "../src/lib/admin/rascunhoLocal";

import {
  assentar,
  botao,
  digitar,
  erroDeApi,
  esperar,
  guardarSessaoDeAdmin,
  json,
  marcar,
  simularRede,
  type ChamadaDeRede,
  type Rota,
} from "./apoio-admin";

const ID = "01HQAAAAAAAAAAAAAAAAAAAAAA";

const RESUMO: ResumoAdminDaCasa = {
  casaId: ID,
  slug: "casa-do-lago",
  nome: "Casa do Lago",
  status: "RASCUNHO",
  ordem: 10,
  destaque: false,
  capacidadeMaxima: 8,
  totalFotos: 0,
  publicacaoPendente: false,
  temPrecos: false,
  completa: false,
  reservasAtivas: 0,
  atualizadoEm: "2026-10-11T18:04:00-03:00",
};

const CASA: Casa = {
  casaId: ID,
  slug: "casa-do-lago",
  nome: "Casa do Lago",
  status: "RASCUNHO",
  ordem: 10,
  destaque: false,
  resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
  descricao: "## Sobre a casa\n\nUma casa de madeira, com varanda para o lago e espaço para toda a família.",
  capacidadeMaxima: 8,
  hospedesInclusos: 6,
  quartos: 3,
  banheiros: 2,
  camas: [],
  comodidades: ["LAGO"],
  localizacao: { enderecoPublico: "Zona rural, Município X - UF", enderecoCompleto: "Estrada Y, km 12" },
  fotos: [],
  tokenIcal: "token",
  publicacaoPendente: false,
  versao: 3,
  criadoEm: "2026-10-01T10:00:00-03:00",
  atualizadoEm: "2026-10-11T18:04:00-03:00",
  atualizadoPor: "sub-1",
};

let raiz: HTMLElement;
const texto = () => raiz.textContent ?? "";
const noCorpo = (c: ChamadaDeRede) => c.corpo as Record<string, unknown>;

const listaCom = (...casas: ResumoAdminDaCasa[]): Rota => (c) =>
  c.metodo === "GET" && c.caminho === "/api/admin/casas" ? json({ casas }) : undefined;
const detalheDe = (casa: Casa): Rota => (c) =>
  c.metodo === "GET" && c.caminho === `/api/admin/casas/${casa.casaId}` ? json(casa) : undefined;

async function abrir(caminho: string, aguardar: () => boolean): Promise<void> {
  window.history.replaceState(null, "", caminho);
  render(h(AppAdmin, {}), raiz);
  await esperar(aguardar, () => `Texto atual: "${texto()}"`);
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  guardarSessaoDeAdmin();
  raiz = document.createElement("div");
  document.body.append(raiz);
  vi.spyOn(window.location, "assign").mockImplementation(vi.fn() as never);
});

afterEach(() => {
  render(null, raiz);
  raiz.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("lista de casas: ações", () => {
  it("'Nova casa' abre o formulário em branco", async () => {
    simularRede([listaCom()]);
    await abrir("/admin/casas", () => texto().includes("Nenhuma casa cadastrada"));

    (raiz.querySelector('a[href="/admin/casas/nova"]') as HTMLAnchorElement).click();
    await esperar(() => texto().includes("Criar casa"), () => texto());
    expect(window.location.pathname).toBe("/admin/casas/nova");
    expect((document.getElementById("campo-nome") as HTMLInputElement).value).toBe("");
  });

  it("cada casa tem um link para editar", async () => {
    simularRede([listaCom(RESUMO)]);
    await abrir("/admin/casas", () => texto().includes("Casa do Lago"));
    expect(raiz.querySelector(`a[href="/admin/casas/${ID}"]`)).not.toBeNull();
  });

  it("mostra o aviso de alterações não publicadas", async () => {
    simularRede([listaCom({ ...RESUMO, publicacaoPendente: true })]);
    await abrir("/admin/casas", () => texto().includes("Casa do Lago"));
    expect(texto()).toContain("Alterações não publicadas");
  });

  describe("ativar (RN7)", () => {
    it("casa incompleta: o servidor recusa e a tela lista o que falta, em português", async () => {
      const chamadas = simularRede([
        listaCom(RESUMO),
        (c) =>
          c.metodo === "POST" && c.caminho.endsWith("/status")
            ? erroDeApi(422, "CASA_INCOMPLETA", "A casa não está pronta para ativar.", { faltando: ["fotos", "precos"] })
            : undefined,
      ]);
      await abrir("/admin/casas", () => texto().includes("Casa do Lago"));

      botao(raiz, "Ativar").click();
      await esperar(() => texto().includes("Ainda não dá para ativar"), () => texto());

      expect(texto()).toContain("adicionar ao menos uma foto");
      expect(texto()).toContain("configurar preços válidos");
      expect(noCorpo(chamadas.at(-1) as ChamadaDeRede)).toEqual({ status: "ATIVA" });
      // Nada mudou na lista: segue rascunho, com o mesmo botão.
      expect(raiz.querySelector(".selo")?.textContent).toBe("Rascunho");
      expect(botao(raiz, "Ativar")).toBeDefined();
    });

    it("casa completa: vira ativa na própria lista, marcada como não publicada", async () => {
      simularRede([
        listaCom({ ...RESUMO, completa: true, temPrecos: true, totalFotos: 3 }),
        (c) =>
          c.metodo === "POST" && c.caminho.endsWith("/status")
            ? json({ ...CASA, status: "ATIVA", versao: 4, publicacaoPendente: true, atualizadoEm: "2026-10-12T10:00:00-03:00" })
            : undefined,
      ]);
      await abrir("/admin/casas", () => texto().includes("Casa do Lago"));

      botao(raiz, "Ativar").click();
      await esperar(() => raiz.querySelector(".selo")?.textContent === "Ativa", () => texto());

      expect(texto()).toContain("Alterações não publicadas");
      expect(botao(raiz, "Desativar")).toBeDefined();
    });

    it("falha de rede: mostra o erro com 'Tentar novamente', sem perder a lista", async () => {
      simularRede([listaCom(RESUMO), (c) => (c.metodo === "POST" ? erroDeApi(500, "ERRO", "x") : undefined)]);
      await abrir("/admin/casas", () => texto().includes("Casa do Lago"));
      botao(raiz, "Ativar").click();
      await esperar(() => texto().includes("Tentar novamente"), () => texto());
      expect(texto()).toContain("Casa do Lago");
    });
  });

  describe("excluir (A5, E5)", () => {
    it("exige digitar o nome da casa; só então o botão libera", async () => {
      simularRede([listaCom(RESUMO)]);
      await abrir("/admin/casas", () => texto().includes("Casa do Lago"));

      botao(raiz, "Excluir Casa do Lago").click();
      await esperar(() => texto().includes("não dá para desfazer"), () => texto());

      const confirmar = botao(raiz, "Excluir definitivamente");
      expect(confirmar.disabled).toBe(true);
      digitar(`confirmar-exclusao-${ID}`, "casa do lago"); // minúsculas: não é o nome
      await esperar(() => botao(raiz, "Excluir definitivamente").disabled, () => "ainda habilitado");
      digitar(`confirmar-exclusao-${ID}`, "Casa do Lago");
      await esperar(() => !botao(raiz, "Excluir definitivamente").disabled, () => "não habilitou");
    });

    it("confirmado: apaga no servidor e a casa sai da lista", async () => {
      const chamadas = simularRede([listaCom(RESUMO), (c) => (c.metodo === "DELETE" ? json({ casaId: ID }) : undefined)]);
      await abrir("/admin/casas", () => texto().includes("Casa do Lago"));

      botao(raiz, "Excluir Casa do Lago").click();
      await esperar(() => document.getElementById(`confirmar-exclusao-${ID}`) !== null, () => texto());
      digitar(`confirmar-exclusao-${ID}`, "Casa do Lago");
      await esperar(() => !botao(raiz, "Excluir definitivamente").disabled, () => "não habilitou");
      botao(raiz, "Excluir definitivamente").click();

      await esperar(() => texto().includes("Nenhuma casa cadastrada"), () => texto());
      expect(chamadas.find((c) => c.metodo === "DELETE")?.caminho).toBe(`/api/admin/casas/${ID}`);
    });

    it("cancelar não chama o servidor", async () => {
      const chamadas = simularRede([listaCom(RESUMO)]);
      await abrir("/admin/casas", () => texto().includes("Casa do Lago"));
      botao(raiz, "Excluir Casa do Lago").click();
      await esperar(() => texto().includes("não dá para desfazer"), () => texto());
      botao(raiz, "Cancelar").click();
      await esperar(() => !texto().includes("não dá para desfazer"), () => texto());
      expect(chamadas.some((c) => c.metodo === "DELETE")).toBe(false);
    });

    it("com reservas ativas o botão fica desligado e explica por quê", async () => {
      simularRede([listaCom({ ...RESUMO, reservasAtivas: 3 })]);
      await abrir("/admin/casas", () => texto().includes("Casa do Lago"));
      expect(botao(raiz, "Excluir Casa do Lago").disabled).toBe(true);
      expect(texto()).toContain("3 reservas ativas");
      expect(texto()).toContain("Desative-a em vez de excluir");
    });

    it("o servidor recusa (reserva futura): a mensagem aparece e a casa fica", async () => {
      simularRede([
        listaCom(RESUMO),
        (c) => (c.metodo === "DELETE" ? erroDeApi(409, "CASA_COM_RESERVAS", "Esta casa tem reservas ou bloqueios ativos. Desative-a em vez de excluir.") : undefined),
      ]);
      await abrir("/admin/casas", () => texto().includes("Casa do Lago"));
      botao(raiz, "Excluir Casa do Lago").click();
      await esperar(() => document.getElementById(`confirmar-exclusao-${ID}`) !== null, () => texto());
      digitar(`confirmar-exclusao-${ID}`, "Casa do Lago");
      await esperar(() => !botao(raiz, "Excluir definitivamente").disabled, () => "não habilitou");
      botao(raiz, "Excluir definitivamente").click();

      await esperar(() => texto().includes("reservas ou bloqueios ativos"), () => texto());
      expect(texto()).toContain("Casa do Lago");
    });
  });
});

const preencherCamposObrigatorios = (): void => {
  digitar("campo-nome", "Casa do Lago");
  digitar("campo-resumo", "Casa de madeira à beira do lago, para até 8 pessoas.");
  digitar("campo-descricao", "## Sobre a casa\n\nUma casa de madeira, com varanda para o lago e espaço para a família.");
  digitar("campo-capacidadeMaxima", "8");
  digitar("campo-hospedesInclusos", "6");
  digitar("campo-quartos", "3");
  digitar("campo-banheiros", "2");
  digitar("campo-localizacao-enderecoPublico", "Zona rural, Município X - UF");
};

describe("criar casa", () => {
  it("o endereço (slug) é sugerido pelo nome, até o admin escrever o seu (RN6)", async () => {
    simularRede([]);
    await abrir("/admin/casas/nova", () => texto().includes("Criar casa"));

    digitar("campo-nome", "Chalé do Mirante");
    await esperar(() => (document.getElementById("campo-slug") as HTMLInputElement).value === "chale-do-mirante", () => "slug não sugerido");

    digitar("campo-slug", "meu-chale");
    digitar("campo-nome", "Chalé do Mirante Novo");
    await esperar(() => (document.getElementById("campo-nome") as HTMLInputElement).value.endsWith("Novo"), () => "nome");
    expect((document.getElementById("campo-slug") as HTMLInputElement).value).toBe("meu-chale");
  });

  it("E2: formulário em branco não chama o servidor, marca as abas e leva o foco ao primeiro erro", async () => {
    const chamadas = simularRede([]);
    await abrir("/admin/casas/nova", () => texto().includes("Criar casa"));

    botao(raiz, "Criar casa").click();
    await esperar(() => texto().includes("campos para corrigir"), () => texto());

    expect(chamadas.some((c) => c.metodo === "POST")).toBe(false);
    expect(texto()).toContain("Use pelo menos 3 caracteres.");
    // As abas com erro ganham o marcador (e o texto para leitor de tela).
    expect(botao(raiz, "Identificação").textContent).toContain("tem campos com erro");
    expect(botao(raiz, "A casa").textContent).toContain("tem campos com erro");
    expect(botao(raiz, "Comodidades").textContent).not.toContain("tem campos com erro");
    await esperar(() => document.activeElement?.id === "campo-nome", () => `foco em #${document.activeElement?.id ?? ""}`);
    expect(document.getElementById("campo-nome")?.getAttribute("aria-invalid")).toBe("true");
  });

  it("erro numa aba escondida abre essa aba", async () => {
    simularRede([]);
    await abrir("/admin/casas/nova", () => texto().includes("Criar casa"));
    preencherCamposObrigatorios();
    digitar("campo-localizacao-mapaEmbedUrl", "http://www.openstreetmap.org/x");
    await assentar();

    botao(raiz, "Criar casa").click();
    await esperar(() => document.activeElement?.id === "campo-localizacao-mapaEmbedUrl", () => `foco em ${document.activeElement?.id ?? "nada"}`);
    expect(document.getElementById("painel-localizacao")?.hasAttribute("hidden")).toBe(false);
    expect(document.getElementById("painel-identificacao")?.hasAttribute("hidden")).toBe(true);
  });

  it("válido: cria como rascunho, vai para a tela da casa e avisa", async () => {
    const chamadas = simularRede([
      (c) => (c.metodo === "POST" && c.caminho === "/api/admin/casas" ? json({ ...CASA, versao: 0 }, 201) : undefined),
      detalheDe({ ...CASA, versao: 0 }),
    ]);
    await abrir("/admin/casas/nova", () => texto().includes("Criar casa"));
    preencherCamposObrigatorios();
    marcar("campo-destaque", true);
    const lago = [...raiz.querySelectorAll<HTMLInputElement>('.comodidades input[type="checkbox"]')].find((i) => i.parentElement?.textContent === "Lago");
    if (lago === undefined) throw new Error("Não há a comodidade Lago");
    lago.checked = true;
    lago.dispatchEvent(new Event("change", { bubbles: true }));
    await assentar();

    botao(raiz, "Criar casa").click();
    await esperar(() => texto().includes("Casa criada como rascunho"), () => texto());

    const envio = noCorpo(chamadas.find((c) => c.metodo === "POST") as ChamadaDeRede);
    expect(envio).toMatchObject({
      nome: "Casa do Lago",
      slug: "casa-do-lago",
      status: "RASCUNHO",
      destaque: true,
      comodidades: ["LAGO"],
      capacidadeMaxima: 8,
      hospedesInclusos: 6,
      quartos: 3,
      banheiros: 2,
      localizacao: { enderecoPublico: "Zona rural, Município X - UF" },
    });
    expect(window.location.pathname).toBe(`/admin/casas/${ID}`);
    expect(botao(raiz, "Salvar alterações")).toBeDefined();
  });

  it("E1: slug já usado fica no campo, com sugestão de um clique", async () => {
    simularRede([(c) => (c.metodo === "POST" ? erroDeApi(409, "SLUG_EM_USO", "Este endereço já está em uso por outra casa.") : undefined)]);
    await abrir("/admin/casas/nova", () => texto().includes("Criar casa"));
    preencherCamposObrigatorios();
    await assentar();

    botao(raiz, "Criar casa").click();
    await esperar(() => texto().includes("já está em uso por outra casa"), () => texto());
    // O foco vai ao campo no efeito seguinte à mensagem: espera, em vez de apostar na ordem.
    await esperar(() => document.activeElement?.id === "campo-slug", () => `foco em #${document.activeElement?.id ?? ""}`);
    expect(texto()).toContain("casa-do-lago-2");

    botao(raiz, "Usar esta sugestão").click();
    await esperar(() => (document.getElementById("campo-slug") as HTMLInputElement).value === "casa-do-lago-2", () => "slug não trocou");
    expect(texto()).not.toContain("Que tal");
  });

  it("falha do servidor: mostra o erro e deixa tentar de novo, sem perder o que foi digitado", async () => {
    simularRede([(c) => (c.metodo === "POST" ? erroDeApi(500, "ERRO", "x") : undefined)]);
    await abrir("/admin/casas/nova", () => texto().includes("Criar casa"));
    preencherCamposObrigatorios();
    await assentar();
    botao(raiz, "Criar casa").click();
    await esperar(() => texto().includes("Tentar novamente"), () => texto());
    expect((document.getElementById("campo-nome") as HTMLInputElement).value).toBe("Casa do Lago");
  });
});

describe("editar casa", () => {
  it("abre com os dados da casa e salva com a versão lida (E9)", async () => {
    const chamadas = simularRede([
      detalheDe(CASA),
      (c) => (c.metodo === "PUT" ? json({ ...CASA, nome: "Casa do Lago Azul", versao: 4, publicacaoPendente: true }) : undefined),
    ]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));
    expect((document.getElementById("campo-nome") as HTMLInputElement).value).toBe("Casa do Lago");
    expect((document.getElementById("campo-localizacao-enderecoCompleto") as HTMLInputElement).value).toBe("Estrada Y, km 12");

    digitar("campo-nome", "Casa do Lago Azul");
    await assentar();
    botao(raiz, "Salvar alterações").click();
    await esperar(() => texto().includes("Alterações salvas"), () => texto());

    const envio = noCorpo(chamadas.find((c) => c.metodo === "PUT") as ChamadaDeRede);
    expect(envio).toMatchObject({ nome: "Casa do Lago Azul", versao: 3 });
    // O endereço exato foi reenviado como estava: abrir e salvar não pode apagá-lo.
    expect(envio["localizacao"]).toMatchObject({ enderecoCompleto: "Estrada Y, km 12" });
    expect(texto()).toContain("só aparecem no site depois que o conteúdo for publicado");
    expect(texto()).toContain("Há alterações que ainda não foram publicadas");
  });

  it("o segundo salvamento usa a versão nova (senão daria falso conflito)", async () => {
    let versao = 3;
    const chamadas = simularRede([
      detalheDe(CASA),
      (c) => (c.metodo === "PUT" ? json({ ...CASA, versao: ++versao }) : undefined),
    ]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));

    digitar("campo-nome", "Casa A");
    await assentar();
    botao(raiz, "Salvar alterações").click();
    await esperar(() => chamadas.filter((c) => c.metodo === "PUT").length === 1 && texto().includes("Alterações salvas"), () => texto());
    digitar("campo-nome", "Casa B");
    await esperar(() => !texto().includes("Alterações salvas"), () => "aviso não saiu");
    await assentar();
    botao(raiz, "Salvar alterações").click();
    await esperar(() => chamadas.filter((c) => c.metodo === "PUT").length === 2, () => texto());

    expect(chamadas.filter((c) => c.metodo === "PUT").map((c) => noCorpo(c)["versao"])).toEqual([3, 4]);
  });

  it("E6: casa já ativa não deixa mudar o endereço (slug) e explica", async () => {
    simularRede([detalheDe({ ...CASA, status: "ATIVA" })]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));
    expect((document.getElementById("campo-slug") as HTMLInputElement).disabled).toBe(true);
    expect(texto()).toContain("quebraria links compartilhados");
  });

  it("casa em rascunho deixa mudar o slug", async () => {
    simularRede([detalheDe(CASA)]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));
    expect((document.getElementById("campo-slug") as HTMLInputElement).disabled).toBe(false);
  });

  it("E9: conflito de versão pede para recarregar e guarda o que foi digitado", async () => {
    simularRede([
      detalheDe(CASA),
      (c) => (c.metodo === "PUT" ? erroDeApi(409, "CONFLITO_VERSAO", "A casa foi alterada em outro lugar.") : undefined),
    ]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));
    digitar("campo-nome", "Casa Editada Aqui");
    await assentar();
    botao(raiz, "Salvar alterações").click();

    await esperar(() => texto().includes("alterada em outra aba"), () => texto());
    expect(botao(raiz, "Recarregar")).toBeDefined();
  });

  it("E6 no servidor (SLUG_IMUTAVEL): a mensagem do servidor aparece", async () => {
    simularRede([
      detalheDe(CASA),
      (c) => (c.metodo === "PUT" ? erroDeApi(422, "SLUG_IMUTAVEL", "O endereço desta casa não pode mais ser alterado depois de publicada.") : undefined),
    ]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));
    digitar("campo-nome", "Outro Nome");
    await assentar();
    botao(raiz, "Salvar alterações").click();
    await esperar(() => texto().includes("não pode mais ser alterado"), () => texto());
  });

  it("casa que não existe: explica, com saída", async () => {
    simularRede([(c) => (c.metodo === "GET" ? erroDeApi(404, "NAO_ENCONTRADO", "Casa não encontrada.") : undefined)]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Tentar novamente"));
    expect(texto()).toContain("Não encontramos o que você procura");
  });

  it("trocar o status pela tela da casa não gera falso conflito no próximo salvamento", async () => {
    const chamadas = simularRede([
      detalheDe(CASA),
      (c) => (c.metodo === "POST" && c.caminho.endsWith("/status") ? json({ ...CASA, status: "ATIVA", versao: 4, publicacaoPendente: true, atualizadoEm: "2026-10-12T10:00:00-03:00" }) : undefined),
      (c) => (c.metodo === "PUT" ? json({ ...CASA, status: "ATIVA", versao: 5 }) : undefined),
    ]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));

    botao(raiz, "Ativar").click();
    await esperar(() => raiz.querySelector(".selo")?.textContent === "Ativa", () => texto());
    // E o endereço (slug) trava assim que a casa deixa de ser rascunho.
    expect((document.getElementById("campo-slug") as HTMLInputElement).disabled).toBe(true);

    digitar("campo-nome", "Nome Depois de Ativar");
    await assentar();
    botao(raiz, "Salvar alterações").click();
    await esperar(() => chamadas.some((c) => c.metodo === "PUT"), () => texto());
    expect(noCorpo(chamadas.find((c) => c.metodo === "PUT") as ChamadaDeRede)["versao"]).toBe(4);
  });
});

describe("rascunho local (A4)", () => {
  const rascunhoDeOutroNome = () => {
    const alterado = { ...formularioDaCasa(CASA), nome: "Nome que eu digitei e não salvei" };
    salvarRascunho(localStorage, ID, alterado, 3);
  };

  it("oferece restaurar o que foi digitado e não salvo", async () => {
    rascunhoDeOutroNome();
    simularRede([detalheDe(CASA)]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("alterações não salvas desta casa"));

    // Enquanto o admin não decide, o formulário segue com o que está salvo.
    expect((document.getElementById("campo-nome") as HTMLInputElement).value).toBe("Casa do Lago");
    botao(raiz, "Restaurar").click();
    await esperar(() => (document.getElementById("campo-nome") as HTMLInputElement).value === "Nome que eu digitei e não salvei", () => "não restaurou");
    expect(texto()).not.toContain("alterações não salvas desta casa");
    // O endereço exato nunca vai ao disco; restaurar não pode apagá-lo do formulário.
    expect((document.getElementById("campo-localizacao-enderecoCompleto") as HTMLInputElement).value).toBe("Estrada Y, km 12");
  });

  it("descartar apaga o rascunho", async () => {
    rascunhoDeOutroNome();
    simularRede([detalheDe(CASA)]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("alterações não salvas desta casa"));
    botao(raiz, "Descartar").click();
    await esperar(() => !texto().includes("alterações não salvas desta casa"), () => texto());
    expect(lerRascunho(localStorage, ID)).toBeUndefined();
    expect((document.getElementById("campo-nome") as HTMLInputElement).value).toBe("Casa do Lago");
  });

  it("avisa quando a casa mudou desde que o rascunho foi guardado", async () => {
    salvarRascunho(localStorage, ID, { ...formularioDaCasa(CASA), nome: "Outro" }, 1);
    simularRede([detalheDe(CASA)]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("alterações não salvas desta casa"));
    expect(texto()).toContain("A casa foi alterada desde então");
  });

  it("rascunho igual ao que está salvo não incomoda", async () => {
    salvarRascunho(localStorage, ID, formularioDaCasa(CASA), 3);
    simularRede([detalheDe(CASA)]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));
    expect(texto()).not.toContain("alterações não salvas desta casa");
  });

  it("digitar guarda o rascunho depois de uma pausa; salvar o apaga", async () => {
    simularRede([detalheDe(CASA), (c) => (c.metodo === "PUT" ? json({ ...CASA, nome: "Digitado", versao: 4 }) : undefined)]);
    await abrir(`/admin/casas/${ID}`, () => texto().includes("Salvar alterações"));

    digitar("campo-nome", "Digitado");
    await esperar(() => lerRascunho(localStorage, ID)?.formulario.nome === "Digitado", () => "rascunho não foi guardado");
    expect(lerRascunho(localStorage, ID)?.formulario.enderecoCompleto).toBe("");

    botao(raiz, "Salvar alterações").click();
    await esperar(() => texto().includes("Alterações salvas"), () => texto());
    expect(lerRascunho(localStorage, ID)).toBeUndefined();
  });
});

describe("rota de casa inválida", () => {
  it("identificador que não é ULID nem chega à API", async () => {
    const chamadas = simularRede([]);
    await abrir("/admin/casas/qualquer-coisa", () => texto().includes("Página não encontrada"));
    expect(chamadas).toEqual([]);
  });
});
