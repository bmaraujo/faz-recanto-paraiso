// @vitest-environment happy-dom
/**
 * O formulário de pedido (UC-P07, UC-P09, ADR-014) contra uma API falsa: reservar e abrir o
 * WhatsApp, a falha que NÃO tira o WhatsApp do ar, datas tomadas no meio do caminho e a fila.
 */
import type { CasaPublicaDetalhe } from "@recanto/shared";
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PedidoDeReserva } from "../src/components/publico/PedidoDeReserva";

import { assentar, botao, digitar, esperar, marcar } from "./apoio-admin";

const CASA = { casaId: "01HQCASA000000000000000001", nome: "Casa do Lago" } as unknown as CasaPublicaDetalhe;
const WHATSAPP_SEM_RESERVA = "https://wa.me/5511988887777?text=ola";

let raiz: HTMLElement;
let chamadas: { caminho: string; corpo: Record<string, unknown> }[];

function api(resposta: (caminho: string) => Response) {
  chamadas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((caminho: string, opcoes?: RequestInit) => {
      chamadas.push({ caminho, corpo: JSON.parse((opcoes?.body as string | undefined) ?? "{}") as Record<string, unknown> });
      return Promise.resolve(resposta(caminho));
    }),
  );
}
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

function montar(modo: "RESERVAR" | "FILA", aoPrecisarAtualizar = vi.fn()) {
  render(
    h(PedidoDeReserva, {
      casa: CASA,
      checkin: "2026-11-20",
      checkout: "2026-11-23",
      hospedes: 7,
      modo,
      urlWhatsAppSemReserva: WHATSAPP_SEM_RESERVA,
      aoPrecisarAtualizar,
    }),
    raiz,
  );
  return aoPrecisarAtualizar;
}

/** Os quatro eventos saem em sequência, como no autopreenchimento do navegador; depois espera o redesenho. */
async function preencher(): Promise<void> {
  digitar("pedido-nome", "Maria Silva");
  digitar("pedido-email", "maria@exemplo.com");
  digitar("pedido-telefone", "(11) 99999-9999");
  marcar("pedido-aceite", true);
  await assentar();
}

const links = () =>
  [...raiz.querySelectorAll("a")].map((a) => ({ texto: (a.textContent ?? "").trim(), href: a.getAttribute("href") ?? "" }));
const texto = () => raiz.textContent ?? "";

/** A aba que o clique abre em branco; o teste vê para onde ela foi levada e se foi fechada. */
const aba = { location: { href: "" }, opener: "x" as unknown, close: vi.fn() };
let abrirAba: ReturnType<typeof vi.fn>;

beforeEach(() => {
  raiz = document.createElement("div");
  document.body.append(raiz);
  aba.location.href = "";
  aba.close.mockClear();
  abrirAba = vi.fn(() => aba);
  vi.stubGlobal("open", abrirAba);
});
afterEach(() => {
  render(null, raiz);
  raiz.remove();
  vi.unstubAllGlobals();
});

describe("reservar e falar no WhatsApp", () => {
  it("antes de abrir o formulário, o WhatsApp sem reserva já está disponível", async () => {
    montar("RESERVAR");
    await assentar();
    expect(links()).toContainEqual({ texto: "Só perguntar pelo WhatsApp, sem reservar", href: WHATSAPP_SEM_RESERVA });
  });

  it("reserva, mostra código e prazo, e oferece o link do WhatsApp COM o código", async () => {
    api(() =>
      json(
        {
          reservaId: "R1",
          codigo: "ABCD1234",
          status: "SOLICITADA",
          expiraEm: "2026-10-03T12:00:00-03:00",
          valores: {},
          token: "tok",
          whatsappUrl: "https://wa.me/5511988887777?text=C%C3%B3digo%3A%20ABCD1234",
        },
        201,
      ),
    );
    const atualizar = montar("RESERVAR");
    botao(raiz, "Reservar e falar").click();
    await assentar();
    await preencher();
    botao(raiz, "Reservar e abrir").click();
    await esperar(() => texto().includes("Datas reservadas para você"), texto);

    expect(chamadas[0]?.caminho).toBe("/api/solicitacoes");
    expect(chamadas[0]?.corpo).toMatchObject({
      casaId: CASA.casaId,
      canal: "WHATSAPP",
      aceiteTermos: true,
      nome: "Maria Silva",
      email: "maria@exemplo.com",
      telefone: "+5511999999999",
      checkin: "2026-11-20",
      checkout: "2026-11-23",
      hospedes: 7,
    });
    expect(texto()).toContain("ABCD1234");
    expect(texto()).toContain("03/10 às 12h00");
    expect(links()).toContainEqual({
      texto: "Abrir o WhatsApp",
      href: "https://wa.me/5511988887777?text=C%C3%B3digo%3A%20ABCD1234",
    });
    expect(links().find((l) => l.texto.startsWith("Acompanhar"))?.href).toBe("/reserva/?id=R1&t=tok");
    expect(atualizar).toHaveBeenCalled(); // o calendário passa a mostrar as datas como reservadas

    // O WhatsApp abre sozinho, numa aba aberta no clique (senão o navegador bloqueia).
    expect(abrirAba).toHaveBeenCalledWith("", "_blank");
    expect(aba.opener).toBeNull();
    expect(aba.location.href).toBe("https://wa.me/5511988887777?text=C%C3%B3digo%3A%20ABCD1234");
    expect(aba.close).not.toHaveBeenCalled();
  });

  it("se o navegador bloquear a aba, o botão 'Abrir o WhatsApp' continua na tela", async () => {
    abrirAba.mockReturnValue(null);
    api(() => json({ reservaId: "R1", codigo: "ABCD1234", status: "SOLICITADA", expiraEm: "2026-10-03T12:00:00-03:00", valores: {}, token: "tok", whatsappUrl: "https://wa.me/5511988887777" }, 201));
    montar("RESERVAR");
    botao(raiz, "Reservar e falar").click();
    await assentar();
    await preencher();
    botao(raiz, "Reservar e abrir").click();
    await esperar(() => texto().includes("Datas reservadas para você"), texto);
    expect(links().some((l) => l.texto === "Abrir o WhatsApp")).toBe(true);
  });

  it("dados inválidos: não chama a API e aponta os campos", async () => {
    api(() => json({}, 201));
    montar("RESERVAR");
    botao(raiz, "Reservar e falar").click();
    await assentar();
    digitar("pedido-nome", "Maria");
    botao(raiz, "Reservar e abrir").click();
    await assentar();
    expect(chamadas).toHaveLength(0);
    expect(texto()).toContain("Informe seu nome e sobrenome.");
    expect(texto()).toContain("Informe um e-mail válido.");
    expect(texto()).toContain("É preciso aceitar para continuar.");
  });

  it("API fora do ar: mensagem clara, formulário preservado e o WhatsApp ainda funciona", async () => {
    api(() => json({}, 500));
    montar("RESERVAR");
    botao(raiz, "Reservar e falar").click();
    await assentar();
    await preencher();
    botao(raiz, "Reservar e abrir").click();
    await esperar(() => texto().includes("Não conseguimos enviar agora"), texto);
    expect((document.getElementById("pedido-nome") as HTMLInputElement).value).toBe("Maria Silva");
    expect(links()).toContainEqual({ texto: "Falar no WhatsApp mesmo assim", href: WHATSAPP_SEM_RESERVA });
    expect(texto()).not.toMatch(/500|SERVIDOR/);
    expect(aba.close).toHaveBeenCalled(); // não deixa uma aba em branco para trás
    expect(aba.location.href).toBe("");
  });

  it("alguém reservou antes: atualiza o calendário e passa a oferecer a fila", async () => {
    api(() =>
      json(
        { erro: "DATAS_INDISPONIVEIS", mensagem: "Estas datas não estão mais disponíveis.", detalhes: { podeEntrarNaFila: true } },
        409,
      ),
    );
    const atualizar = montar("RESERVAR");
    botao(raiz, "Reservar e falar").click();
    await assentar();
    await preencher();
    botao(raiz, "Reservar e abrir").click();
    await esperar(() => texto().includes("não estão mais disponíveis"), texto);
    expect(atualizar).toHaveBeenCalled();
    expect(texto()).toContain("Entrar na fila de espera");
    expect(botao(raiz, "Entrar na fila")).toBeTruthy();
  });

  it("o honeypot e o tempo de preenchimento vão junto, para o servidor decidir", async () => {
    api(() =>
      json({ reservaId: "R1", codigo: "X", status: "SOLICITADA", expiraEm: "2026-10-03T12:00:00-03:00", valores: {}, token: "t" }, 201),
    );
    montar("RESERVAR");
    botao(raiz, "Reservar e falar").click();
    await assentar();
    await preencher();
    botao(raiz, "Reservar e abrir").click();
    await esperar(() => chamadas.length > 0, () => "sem chamada");
    expect(chamadas[0]?.corpo).toMatchObject({ _hp: "" });
    expect(typeof chamadas[0]?.corpo._t).toBe("number");
  });
});

describe("fila de espera", () => {
  it("deixa claro que não é reserva e exige o aviso antes de enviar", async () => {
    api(() => json({}, 201));
    montar("FILA");
    expect(texto()).toContain("Estas datas estão reservadas");
    botao(raiz, "Entrar na fila de espera").click();
    await assentar();
    expect(texto()).toContain("não é uma reserva");
    await preencher();
    marcar("pedido-aceite", false);
    await assentar();
    botao(raiz, "Entrar na fila").click();
    await assentar();
    expect(chamadas).toHaveLength(0);
    expect(texto()).toContain("É preciso aceitar para continuar.");
  });

  it("entra na fila e entrega o link de acompanhamento, avisando para guardá-lo", async () => {
    api(() =>
      json(
        { esperaId: "E1", status: "AGUARDANDO", checkin: "2026-11-20", checkout: "2026-11-23", expiraEm: "2026-11-20T02:00:00-03:00", token: "tok" },
        201,
      ),
    );
    montar("FILA");
    botao(raiz, "Entrar na fila de espera").click();
    await assentar();
    await preencher();
    botao(raiz, "Entrar na fila").click();
    await esperar(() => texto().includes("Você está na fila"), texto);
    expect(chamadas[0]?.caminho).toBe("/api/fila");
    expect(chamadas[0]?.corpo).toMatchObject({ aceiteAviso: true, aceitePrivacidade: true });
    expect(links().find((l) => l.texto === "Acompanhar minha posição")?.href).toBe("/fila/?id=E1&t=tok");
    expect(texto()).toContain("Guarde este link");
    expect(texto()).toContain("você não tem a reserva ainda");
    // Como ao reservar, o WhatsApp abre sozinho; sem reserva, a conversa é a de sempre (sem código).
    expect(abrirAba).toHaveBeenCalledWith("", "_blank");
    expect(aba.location.href).toBe(WHATSAPP_SEM_RESERVA);
  });

  it("se a fila falhar, a aba em branco é fechada", async () => {
    api(() => json({}, 500));
    montar("FILA");
    botao(raiz, "Entrar na fila de espera").click();
    await assentar();
    await preencher();
    botao(raiz, "Entrar na fila").click();
    await esperar(() => texto().includes("Não conseguimos enviar agora"), texto);
    expect(aba.close).toHaveBeenCalled();
    expect(aba.location.href).toBe("");
  });
});

describe("telefone", () => {
  it("formata no padrão brasileiro enquanto a pessoa digita", async () => {
    api(() => json({ reservaId: "R1", codigo: "ABCD1234", status: "SOLICITADA", expiraEm: "2026-10-03T12:00:00-03:00", valores: {}, token: "tok" }, 201));
    montar("RESERVAR");
    botao(raiz, "Reservar e falar").click();
    await assentar();
    digitar("pedido-telefone", "11999999999");
    await assentar();
    expect((document.getElementById("pedido-telefone") as HTMLInputElement).value).toBe("(11) 99999-9999");
  });
});
