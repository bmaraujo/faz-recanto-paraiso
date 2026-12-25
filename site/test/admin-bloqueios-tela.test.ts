// @vitest-environment happy-dom
/**
 * A tela de bloqueios do backoffice (UC-A05), contra uma API falsa: a lista por casa, o formulário
 * com a contagem de noites, cada erro do contrato (E1–E9) e a remoção com confirmação. As regras
 * puras têm teste próprio (`admin-formulario-bloqueio`); aqui se confere que a tela as usa.
 */
import type { ResumoAdminDaCasa } from "@recanto/shared";
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";
import type { BloqueioCriado, ItemDeBloqueio } from "../src/lib/admin/apiAdmin";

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

const LAGO = "01HQAAAAAAAAAAAAAAAAAAAAAA";
const MATA = "01HQBBBBBBBBBBBBBBBBBBBBBB";

const casa = (casaId: string, nome: string): ResumoAdminDaCasa => ({
  casaId,
  slug: nome.toLowerCase().replace(/\s/g, "-"),
  nome,
  status: "ATIVA",
  ordem: 10,
  destaque: false,
  capacidadeMaxima: 8,
  totalFotos: 3,
  publicacaoPendente: false,
  temPrecos: true,
  completa: true,
  reservasAtivas: 0,
  atualizadoEm: "2026-10-11T18:04:00-03:00",
});

const CASA_LAGO = casa(LAGO, "Casa do Lago");
const CASA_MATA = casa(MATA, "Casa da Mata");

const item = (bloqueioId: string, casaId: string, casaNome: string, inicio: string, fim: string, totalNoites: number, motivo: string): ItemDeBloqueio => ({
  bloqueioId,
  casaId,
  casaNome,
  inicio,
  fim,
  totalNoites,
  motivo,
  criadoPor: "sub-1",
  criadoEm: "2026-10-01T10:00:00-03:00",
});

const B_BOMBA = item("01HRAAAAAAAAAAAAAAAAAAAAAA", LAGO, "Casa do Lago", "2099-12-10", "2099-12-15", 6, "Manutenção da bomba");
const B_NATAL = item("01HRBBBBBBBBBBBBBBBBBBBBBB", LAGO, "Casa do Lago", "2099-12-24", "2099-12-26", 3, "Natal em família");
const B_REFORMA = item("01HRCCCCCCCCCCCCCCCCCCCCCC", MATA, "Casa da Mata", "2100-07-01", "2100-07-31", 31, "Reforma");

const criadoDe = (casaId: string, inicio: string, fim: string, extra: Partial<BloqueioCriado> = {}): BloqueioCriado => ({
  bloqueioId: `01HRN${casaId.slice(5, 9)}NNNNNNNNNNNNNNNNN`.slice(0, 26),
  casaId,
  inicio,
  fim,
  motivo: "Reforma",
  noites: [],
  totalNoites: 6,
  noitesIgnoradas: [],
  criadoEm: "2026-11-01T10:00:00-03:00",
  criadoPor: "sub-1",
  avisos: [],
  ...extra,
});

let raiz: HTMLElement;
const texto = () => raiz.textContent ?? "";
const noCorpo = (c: ChamadaDeRede) => c.corpo as Record<string, unknown>;
const postsDeBloqueio = (chamadas: ChamadaDeRede[]) => chamadas.filter((c) => c.metodo === "POST" && c.caminho === "/api/admin/bloqueios");

const carga = (casas: ResumoAdminDaCasa[], bloqueios: ItemDeBloqueio[]): Rota => (c) => {
  if (c.metodo === "GET" && c.caminho === "/api/admin/casas") return json({ casas });
  if (c.metodo === "GET" && c.caminho === "/api/admin/bloqueios") return json({ bloqueios });
  return undefined;
};

const criacao = (responder: (corpo: Record<string, unknown>) => Response): Rota => (c) =>
  c.metodo === "POST" && c.caminho === "/api/admin/bloqueios" ? responder(noCorpo(c)) : undefined;

async function abrir(aguardar: () => boolean = () => !texto().includes("Carregando")): Promise<void> {
  window.history.replaceState(null, "", "/admin/bloqueios");
  render(h(AppAdmin, {}), raiz);
  await esperar(aguardar, () => `Texto atual: "${texto()}"`);
}

async function abrirFormulario(): Promise<void> {
  botao(raiz, "Novo bloqueio").click();
  await esperar(() => document.getElementById("campo-bloqueio-inicio") !== null, () => texto());
}

async function preencher(inicio: string, fim: string, motivo: string): Promise<void> {
  digitar("campo-bloqueio-inicio", inicio);
  digitar("campo-bloqueio-fim", fim);
  digitar("campo-bloqueio-motivo", motivo);
  await assentar();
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

describe("lista de bloqueios", () => {
  it("agrupa por casa e mostra período, noites e motivo", async () => {
    simularRede([carga([CASA_LAGO, CASA_MATA], [B_BOMBA, B_NATAL, B_REFORMA])]);
    await abrir(() => texto().includes("Reforma"));

    const titulos = [...raiz.querySelectorAll("h2")].map((t) => t.textContent);
    expect(titulos).toEqual(["Casa da Mata", "Casa do Lago"]);
    expect(texto()).toContain("10 a 15/12/2099");
    expect(texto()).toContain("6 noites");
    expect(texto()).toContain("Manutenção da bomba");
    expect(texto()).toContain("24 a 26/12/2099");
    expect(texto()).toContain("01 a 31/07/2100");
    expect(texto()).toContain("31 noites");
  });

  it("sem bloqueios, explica e oferece criar", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    expect(botao(raiz, "Novo bloqueio").disabled).toBe(false);
  });

  it("sem casas cadastradas, não dá para bloquear e a tela diz por quê", async () => {
    simularRede([carga([], [])]);
    await abrir(() => texto().includes("Cadastre uma casa"));
    expect(botao(raiz, "Novo bloqueio").disabled).toBe(true);
  });

  it("o menu leva a esta tela e marca a página atual", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    const link = raiz.querySelector('nav a[href="/admin/bloqueios"]');
    expect(link?.getAttribute("aria-current")).toBe("page");
  });

  it("erro ao carregar: diz o que houve e deixa tentar de novo", async () => {
    let falhar = true;
    simularRede([
      (c) => (c.caminho === "/api/admin/casas" ? json({ casas: [CASA_LAGO] }) : undefined),
      (c) => {
        if (c.caminho !== "/api/admin/bloqueios") return undefined;
        return falhar ? erroDeApi(500, "ERRO_INTERNO", "falhou") : json({ bloqueios: [B_BOMBA] });
      },
    ]);
    await abrir(() => texto().includes("Tentar novamente"));
    expect(raiz.querySelector('[role="alert"]')).not.toBeNull();

    falhar = false;
    botao(raiz, "Tentar novamente").click();
    await esperar(() => texto().includes("Manutenção da bomba"), () => texto());
  });
});

describe("novo bloqueio: o formulário", () => {
  it("com uma só casa, ela já vem escolhida e não há 'todas as casas'", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();

    expect((document.getElementById(`bloqueio-casa-${LAGO}`) as HTMLInputElement).checked).toBe(true);
    expect(document.getElementById("bloqueio-todas-as-casas")).toBeNull();
  });

  it("com várias casas, nenhuma vem escolhida", async () => {
    simularRede([carga([CASA_LAGO, CASA_MATA], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    expect((document.getElementById(`bloqueio-casa-${LAGO}`) as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById(`bloqueio-casa-${MATA}`) as HTMLInputElement).checked).toBe(false);
  });

  it("mostra quantas noites e quais, antes de confirmar", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    expect(texto()).not.toContain("noites bloqueadas");

    await preencher("2099-12-10", "2099-12-15", "Manutenção");
    expect(texto()).toContain("→ 6 noites bloqueadas (10, 11, 12, 13, 14, 15)");
  });

  it("uma única noite", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    await preencher("2099-12-10", "2099-12-10", "Visita");
    expect(texto()).toContain("→ 1 noite bloqueadas (10)");
  });

  it("fim antes do início: erro no campo na hora, sem contagem (E1)", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    await preencher("2099-12-15", "2099-12-10", "Manutenção");

    expect(document.getElementById("campo-bloqueio-fim-erro")?.textContent).toBe("A data final não pode ser anterior à de início.");
    expect(document.getElementById("campo-bloqueio-fim")?.getAttribute("aria-invalid")).toBe("true");
    expect(texto()).not.toContain("noites bloqueadas");
  });

  it("mais de 60 noites: orienta a dividir (E4)", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    await preencher("2099-01-01", "2099-12-31", "O ano todo");
    expect(document.getElementById("campo-bloqueio-fim-erro")?.textContent).toContain("divida em dois ou mais bloqueios");
  });

  it("período que começa no passado: permitido, com aviso (A5)", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    await preencher("2020-01-01", "2020-01-03", "Registro histórico");
    expect(texto()).toContain("começa em uma data que já passou");
    expect(texto()).toContain("3 noites bloqueadas");
  });

  it("enviar vazio não chama a API, mostra o que falta e leva o foco ao primeiro campo", async () => {
    const chamadas = simularRede([carga([CASA_LAGO, CASA_MATA], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    expect(texto()).not.toContain("Escolha ao menos uma casa");

    botao(raiz, "Bloquear").click();
    await esperar(() => texto().includes("Escolha ao menos uma casa"), () => texto());
    expect(texto()).toContain("Informe a data de início.");
    expect(texto()).toContain("Informe a data final.");
    expect(texto()).toContain("Informe o motivo (uso interno).");
    expect(postsDeBloqueio(chamadas)).toHaveLength(0);
    await esperar(() => document.activeElement === document.getElementById("bloqueio-todas-as-casas"), () => String(document.activeElement?.id));
  });

  it("com a casa escolhida, o foco vai ao primeiro campo com erro", async () => {
    simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    botao(raiz, "Bloquear").click();
    await esperar(() => document.activeElement === document.getElementById("campo-bloqueio-inicio"), () => String(document.activeElement?.id));
  });

  it("Cancelar fecha o formulário sem chamar a API", async () => {
    const chamadas = simularRede([carga([CASA_LAGO], [])]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    botao(raiz, "Cancelar").click();
    await esperar(() => document.getElementById("campo-bloqueio-inicio") === null, () => texto());
    expect(postsDeBloqueio(chamadas)).toHaveLength(0);
  });
});

describe("criar", () => {
  it("envia casa, período e motivo (sem espaços nas pontas); a lista e o resumo se atualizam", async () => {
    const chamadas = simularRede([
      carga([CASA_LAGO], [B_NATAL]),
      criacao((corpo) => json(criadoDe(LAGO, String(corpo["inicio"]), String(corpo["fim"]), { motivo: "Manutenção", bloqueioId: "01HRDDDDDDDDDDDDDDDDDDDDDD" }), 201)),
    ]);
    await abrir(() => texto().includes("Natal em família"));
    await abrirFormulario();
    await preencher("2099-12-10", "2099-12-15", "  Manutenção  ");
    botao(raiz, "Bloquear").click();
    await esperar(() => document.getElementById("campo-bloqueio-inicio") === null, () => texto());

    const [post] = postsDeBloqueio(chamadas);
    expect(post?.corpo).toEqual({ casaId: LAGO, inicio: "2099-12-10", fim: "2099-12-15", motivo: "Manutenção" });
    expect(texto()).toContain("Casa do Lago bloqueada em 10 a 15/12/2099 (6 noites).");
    // A lista já mostra o novo, antes do de Natal (ordenada por data), sem nova consulta.
    expect(texto().indexOf("Manutenção")).toBeLessThan(texto().indexOf("Natal em família"));
    expect(chamadas.filter((c) => c.caminho === "/api/admin/bloqueios" && c.metodo === "GET")).toHaveLength(1);
  });

  it("não envia e-mail nem chama nada além do bloqueio (RN12)", async () => {
    const chamadas = simularRede([carga([CASA_LAGO], []), criacao(() => json(criadoDe(LAGO, "2099-12-10", "2099-12-15"), 201))]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    await preencher("2099-12-10", "2099-12-15", "Reforma");
    botao(raiz, "Bloquear").click();
    await esperar(() => texto().includes("bloqueada em"), () => texto());
    expect(chamadas.map((c) => `${c.metodo} ${c.caminho}`)).toEqual([
      "GET /api/admin/casas",
      "GET /api/admin/bloqueios",
      "POST /api/admin/bloqueios",
    ]);
  });

  it("enquanto envia, o botão fica desligado e um segundo clique não duplica", async () => {
    let soltar: (resposta: Response) => void = () => undefined;
    const chamadas = simularRede([
      carga([CASA_LAGO], []),
      // A resposta fica pendente até o teste soltar.
      (c) =>
        c.metodo === "POST"
          ? new Promise<Response>((resolver) => {
              soltar = resolver;
            })
          : undefined,
    ]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    await preencher("2099-12-10", "2099-12-15", "Reforma");

    botao(raiz, "Bloquear").click();
    await esperar(() => texto().includes("Bloqueando…"), () => texto());
    expect(botao(raiz, "Bloqueando").disabled).toBe(true);
    (raiz.querySelector("form") as HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await assentar();
    expect(chamadas.filter((c) => c.metodo === "POST")).toHaveLength(1);

    soltar(json(criadoDe(LAGO, "2099-12-10", "2099-12-15"), 201));
    await esperar(() => texto().includes("bloqueada em"), () => texto());
  });

  it("bloqueio no passado: a tela mostra o aviso do servidor e o resumo, mas não o põe na lista (que é de hoje em diante)", async () => {
    simularRede([
      carga([CASA_LAGO], []),
      criacao(() =>
        json(
          criadoDe(LAGO, "2020-01-01", "2020-01-03", {
            totalNoites: 3,
            avisos: [{ codigo: "BLOQUEIO_NO_PASSADO", mensagem: "Este bloqueio começa em uma data que já passou." }],
          }),
          201,
        ),
      ),
    ]);
    await abrir(() => texto().includes("Nenhum bloqueio"));
    await abrirFormulario();
    await preencher("2020-01-01", "2020-01-03", "Registro");
    botao(raiz, "Bloquear").click();
    await esperar(() => texto().includes("bloqueada em 01 a 03/01/2020"), () => texto());
    expect(texto()).toContain("Este bloqueio começa em uma data que já passou.");
    expect(raiz.querySelectorAll(".bloqueio")).toHaveLength(0);
  });

  describe("conflitos", () => {
    const conflitoDeReserva = () =>
      erroDeApi(409, "DATAS_INDISPONIVEIS", "Há reservas nesse período. Cancele a reserva antes de bloquear.", {
        conflitos: [
          { data: "2099-12-12", tipo: "RESERVA", reservaId: "r1", status: "CONFIRMADA" },
          { data: "2099-12-13", tipo: "EXTERNO", canal: "AIRBNB" },
        ],
      });

    it("reserva ou evento externo: nomeia o que ocupa cada noite, preserva os dados e não oferece ignorar (E2, E3, RN4)", async () => {
      simularRede([carga([CASA_LAGO], []), criacao(conflitoDeReserva)]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("Cancele a reserva antes de bloquear"), () => texto());

      expect(texto()).toContain("12/12/2099: reserva confirmada");
      expect(texto()).toContain("13/12/2099: reserva de outra plataforma (Airbnb)");
      expect(texto()).not.toContain("Bloquear só as noites livres");
      expect((document.getElementById("campo-bloqueio-inicio") as HTMLInputElement).value).toBe("2099-12-10");
      expect((document.getElementById("campo-bloqueio-motivo") as HTMLInputElement).value).toBe("Reforma");
      expect(raiz.querySelectorAll(".bloqueio")).toHaveLength(0);
    });

    it("só noites já bloqueadas: oferece bloquear só as livres e mostra as ignoradas (A6)", async () => {
      let tentativa = 0;
      const chamadas = simularRede([
        carga([CASA_LAGO], []),
        criacao((corpo) => {
          tentativa += 1;
          if (corpo["ignorarNoitesBloqueadas"] === true) {
            return json(criadoDe(LAGO, "2099-12-10", "2099-12-15", { totalNoites: 5, noitesIgnoradas: ["2099-12-12"] }), 201);
          }
          return erroDeApi(409, "DATAS_INDISPONIVEIS", "Todas as noites informadas, ou parte delas, já estão bloqueadas.", {
            conflitos: [{ data: "2099-12-12", tipo: "BLOQUEIO", bloqueioId: "b1" }],
          });
        }),
      ]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("Bloquear só as noites livres"), () => texto());
      expect(texto()).toContain("12/12/2099: já bloqueada");

      botao(raiz, "Bloquear só as noites livres").click();
      await esperar(() => texto().includes("bloqueada em"), () => texto());
      expect(tentativa).toBe(2);
      expect(postsDeBloqueio(chamadas)[1]?.corpo).toMatchObject({ ignorarNoitesBloqueadas: true });
      // Nunca em silêncio: a tela diz quais noites já estavam bloqueadas.
      expect(texto()).toContain("Já estavam bloqueadas e foram mantidas: 12/12/2099.");
      expect(texto()).toContain("(5 noites)");
    });

    it("mexer nas datas depois do conflito limpa o resultado, que era de outro período", async () => {
      simularRede([carga([CASA_LAGO], []), criacao(conflitoDeReserva)]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("reserva confirmada"), () => texto());

      digitar("campo-bloqueio-fim", "2099-12-11");
      await assentar();
      expect(texto()).not.toContain("reserva confirmada");
    });

    it("muitos conflitos: lista os primeiros e resume o resto", async () => {
      const conflitos = Array.from({ length: 12 }, (_, i) => ({
        data: `2099-12-${String(i + 1).padStart(2, "0")}`,
        tipo: "RESERVA",
        reservaId: "r",
        status: "CONFIRMADA",
      }));
      simularRede([carga([CASA_LAGO], []), criacao(() => erroDeApi(409, "DATAS_INDISPONIVEIS", "Há reservas nesse período.", { conflitos }))]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      await preencher("2099-12-01", "2099-12-20", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("e mais 4 noites"), () => texto());
      expect(raiz.querySelectorAll(".mensagem--erro li")).toHaveLength(9);
    });
  });

  describe("falhas", () => {
    it("rede caiu: avisa, preserva tudo e deixa tentar de novo (E8)", async () => {
      let derrubar = true;
      const chamadas = simularRede([
        carga([CASA_LAGO], []),
        criacao(() => {
          if (derrubar) throw new TypeError("Failed to fetch");
          return json(criadoDe(LAGO, "2099-12-10", "2099-12-15"), 201);
        }),
      ]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("Não conseguimos nos conectar"), () => texto());
      expect((document.getElementById("campo-bloqueio-motivo") as HTMLInputElement).value).toBe("Reforma");

      derrubar = false;
      botao(raiz, "Tentar novamente").click();
      await esperar(() => texto().includes("bloqueada em"), () => texto());
      expect(postsDeBloqueio(chamadas)).toHaveLength(2);
    });

    it("sessão expirada no meio: leva de volta ao login, sem perder o formulário na tela", async () => {
      simularRede([carga([CASA_LAGO], []), criacao(() => json({}, 401))]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("Sua sessão expirou"), () => texto());
      expect((document.getElementById("campo-bloqueio-motivo") as HTMLInputElement).value).toBe("Reforma");
      expect(botao(raiz, "Entrar novamente")).toBeDefined();
    });

    it("dado recusado pelo servidor (422): mostra a mensagem dele", async () => {
      simularRede([
        carga([CASA_LAGO], []),
        criacao(() => erroDeApi(422, "MAXIMO_NOITES", "Bloqueie em períodos de até 60 noites.", { campos: ["inicio", "fim"] })),
      ]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("Bloqueie em períodos de até 60 noites."), () => texto());
    });
  });

  describe("várias casas (A2)", () => {
    it("'Todas as casas' cria um bloqueio por casa", async () => {
      const chamadas = simularRede([
        carga([CASA_LAGO, CASA_MATA], []),
        criacao((corpo) => json(criadoDe(String(corpo["casaId"]), "2099-12-10", "2099-12-15"), 201)),
      ]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      marcar("bloqueio-todas-as-casas", true);
      await preencher("2099-12-10", "2099-12-15", "Reforma geral");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("Casa da Mata bloqueada"), () => texto());

      expect(postsDeBloqueio(chamadas).map((c) => noCorpo(c)["casaId"])).toEqual([LAGO, MATA]);
      expect(texto()).toContain("Casa do Lago bloqueada");
      expect(raiz.querySelectorAll(".bloqueio")).toHaveLength(2);
    });

    it("marcar e desmarcar 'Todas' acompanha as casas", async () => {
      simularRede([carga([CASA_LAGO, CASA_MATA], [])]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      marcar("bloqueio-todas-as-casas", true);
      await assentar();
      expect((document.getElementById(`bloqueio-casa-${MATA}`) as HTMLInputElement).checked).toBe(true);
      marcar(`bloqueio-casa-${MATA}`, false);
      await assentar();
      expect((document.getElementById("bloqueio-todas-as-casas") as HTMLInputElement).checked).toBe(false);
      marcar("bloqueio-todas-as-casas", false);
      await assentar();
      expect((document.getElementById(`bloqueio-casa-${LAGO}`) as HTMLInputElement).checked).toBe(false);
    });

    it("uma casa com conflito: a outra é criada, e só a que falhou continua no formulário", async () => {
      const chamadas = simularRede([
        carga([CASA_LAGO, CASA_MATA], []),
        criacao((corpo) =>
          corpo["casaId"] === MATA
            ? erroDeApi(409, "DATAS_INDISPONIVEIS", "Há reservas nesse período. Cancele a reserva antes de bloquear.", {
                conflitos: [{ data: "2099-12-12", tipo: "RESERVA", reservaId: "r", status: "SOLICITADA" }],
              })
            : json(criadoDe(LAGO, "2099-12-10", "2099-12-15"), 201),
        ),
      ]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      marcar("bloqueio-todas-as-casas", true);
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("12/12/2099: reserva solicitada"), () => texto());

      // O formulário segue aberto, com o nome da casa que falhou no aviso, e a que deu certo já está na lista.
      expect(texto()).toContain("Casa da Mata:");
      expect(texto()).toContain("Casa do Lago bloqueada em");
      expect((document.getElementById(`bloqueio-casa-${LAGO}`) as HTMLInputElement).checked).toBe(false);
      expect((document.getElementById(`bloqueio-casa-${MATA}`) as HTMLInputElement).checked).toBe(true);
      expect(raiz.querySelectorAll(".bloqueio")).toHaveLength(1);

      // Reenviar não repete a casa que já foi bloqueada.
      botao(raiz, "Bloquear").click();
      await esperar(() => postsDeBloqueio(chamadas).length === 3, () => String(postsDeBloqueio(chamadas).length));
      expect(postsDeBloqueio(chamadas).map((c) => noCorpo(c)["casaId"])).toEqual([LAGO, MATA, MATA]);
    });

    it("resolver uma casa não apaga o aviso de outra que ainda está pendente", async () => {
      simularRede([
        carga([CASA_LAGO, CASA_MATA], []),
        criacao((corpo) => {
          if (corpo["casaId"] === MATA) {
            return erroDeApi(409, "DATAS_INDISPONIVEIS", "Há reservas nesse período. Cancele a reserva antes de bloquear.", {
              conflitos: [{ data: "2099-12-13", tipo: "RESERVA", reservaId: "r", status: "CONFIRMADA" }],
            });
          }
          if (corpo["ignorarNoitesBloqueadas"] === true) return json(criadoDe(LAGO, "2099-12-10", "2099-12-15", { noitesIgnoradas: ["2099-12-12"] }), 201);
          return erroDeApi(409, "DATAS_INDISPONIVEIS", "Parte das noites já está bloqueada.", {
            conflitos: [{ data: "2099-12-12", tipo: "BLOQUEIO", bloqueioId: "b1" }],
          });
        }),
      ]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      marcar("bloqueio-todas-as-casas", true);
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("Bloquear só as noites livres"), () => texto());
      expect(texto()).toContain("Casa da Mata:");

      botao(raiz, "Bloquear só as noites livres").click();
      await esperar(() => texto().includes("Casa do Lago bloqueada"), () => texto());
      // A Mata continua com o problema dela à vista, e é a única que segue escolhida.
      expect(texto()).toContain("13/12/2099: reserva confirmada");
      expect(document.getElementById("campo-bloqueio-inicio")).not.toBeNull();
      expect((document.getElementById(`bloqueio-casa-${MATA}`) as HTMLInputElement).checked).toBe(true);
      expect((document.getElementById(`bloqueio-casa-${LAGO}`) as HTMLInputElement).checked).toBe(false);
    });

    it("rede cai na primeira casa: as outras ficam 'não enviadas' e a tela diz", async () => {
      const chamadas = simularRede([
        carga([CASA_LAGO, CASA_MATA], []),
        criacao(() => {
          throw new TypeError("Failed to fetch");
        }),
      ]);
      await abrir(() => texto().includes("Nenhum bloqueio"));
      await abrirFormulario();
      marcar("bloqueio-todas-as-casas", true);
      await preencher("2099-12-10", "2099-12-15", "Reforma");
      botao(raiz, "Bloquear").click();
      await esperar(() => texto().includes("não foi enviada"), () => texto());
      expect(postsDeBloqueio(chamadas)).toHaveLength(1);
      expect(texto()).toContain("Casa da Mata:");
    });
  });
});

/** O botão de confirmar dentro do aviso (o da linha tem texto parecido, mas só abre o aviso). */
const confirmar = (): HTMLButtonElement => botao(raiz.querySelector('[role="group"]') as HTMLElement, "Remover bloqueio");

describe("remover", () => {
  it("pede confirmação nomeando a casa e as datas; cancelar não chama a API", async () => {
    const chamadas = simularRede([carga([CASA_LAGO], [B_BOMBA])]);
    await abrir(() => texto().includes("Manutenção da bomba"));

    botao(raiz, "Remover").click();
    await esperar(() => texto().includes("Remover o bloqueio de"), () => texto());
    expect(texto()).toContain("Remover o bloqueio de Casa do Lago em 10 a 15/12/2099?");
    expect(texto()).toContain("As datas voltam a ficar disponíveis");

    botao(raiz, "Cancelar").click();
    await esperar(() => !texto().includes("Remover o bloqueio de"), () => texto());
    expect(chamadas.filter((c) => c.metodo === "DELETE")).toHaveLength(0);
    expect(texto()).toContain("Manutenção da bomba");
  });

  it("confirmar apaga o bloqueio certo e tira da lista", async () => {
    const chamadas = simularRede([
      carga([CASA_LAGO], [B_BOMBA, B_NATAL]),
      (c) => (c.metodo === "DELETE" ? json({ bloqueioId: B_BOMBA.bloqueioId, noitesLiberadas: 6 }) : undefined),
    ]);
    await abrir(() => texto().includes("Manutenção da bomba"));

    botao(raiz, "Remover").click();
    await esperar(() => raiz.querySelector('[role="group"]') !== null, () => texto());
    confirmar().click();
    await esperar(() => !texto().includes("Manutenção da bomba"), () => texto());

    expect(chamadas.filter((c) => c.metodo === "DELETE").map((c) => c.caminho)).toEqual([`/api/admin/bloqueios/${B_BOMBA.bloqueioId}`]);
    expect(texto()).toContain("Natal em família");
  });

  it("o botão de cada linha diz de qual bloqueio é (leitor de tela)", async () => {
    simularRede([carga([CASA_LAGO], [B_BOMBA, B_NATAL])]);
    await abrir(() => texto().includes("Natal em família"));
    const rotulos = [...raiz.querySelectorAll(".bloqueio > button")].map((b) => b.textContent);
    expect(rotulos).toEqual(["Remover bloqueio de Casa do Lago, 10 a 15/12/2099", "Remover bloqueio de Casa do Lago, 24 a 26/12/2099"]);
  });

  it("falha ao remover: o bloqueio continua na lista, com erro e nova tentativa", async () => {
    let falhar = true;
    simularRede([
      carga([CASA_LAGO], [B_BOMBA]),
      (c) => {
        if (c.metodo !== "DELETE") return undefined;
        return falhar ? erroDeApi(500, "ERRO_INTERNO", "falhou") : json({ bloqueioId: B_BOMBA.bloqueioId, noitesLiberadas: 6 });
      },
    ]);
    await abrir(() => texto().includes("Manutenção da bomba"));
    botao(raiz, "Remover").click();
    await esperar(() => raiz.querySelector('[role="group"]') !== null, () => texto());
    confirmar().click();
    await esperar(() => texto().includes("Não conseguimos falar com o servidor"), () => texto());
    expect(texto()).toContain("Manutenção da bomba");

    falhar = false;
    botao(raiz, "Tentar novamente").click();
    await esperar(() => !texto().includes("Manutenção da bomba"), () => texto());
  });

  it("remover o que já tinha sido removido (outra aba) também conclui: o servidor é idempotente (E7)", async () => {
    simularRede([
      carga([CASA_LAGO], [B_BOMBA]),
      (c) => (c.metodo === "DELETE" ? json({ bloqueioId: B_BOMBA.bloqueioId, noitesLiberadas: 0 }) : undefined),
    ]);
    await abrir(() => texto().includes("Manutenção da bomba"));
    botao(raiz, "Remover").click();
    await esperar(() => raiz.querySelector('[role="group"]') !== null, () => texto());
    confirmar().click();
    await esperar(() => texto().includes("Nenhum bloqueio"), () => texto());
  });
});
