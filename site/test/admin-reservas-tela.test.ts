// @vitest-environment happy-dom
/**
 * As telas de reservas e fila do backoffice (UC-A06..A09, UC-A17) contra uma API falsa: a lista por
 * situação, confirmar com desconto e aviso da fila, recusar com motivo, estender o prazo e remover da
 * fila. As regras puras têm teste próprio (`admin-reservas-logica`).
 */
import { h, render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAdmin } from "../src/components/admin/AppAdmin";
import type { EntradaDaFilaDoAdmin, ReservaDoAdmin } from "../src/lib/admin/apiAdmin";

import {
  assentar,
  botao,
  erroDeApi,
  esperar,
  guardarSessaoDeAdmin,
  json,
  simularRede,
  type ChamadaDeRede,
  type Rota,
} from "./apoio-admin";

const reserva = (extra: Partial<ReservaDoAdmin> = {}): ReservaDoAdmin => ({
  reservaId: "01HQRESERVA00000000000AAAA",
  casaId: "C1",
  casaNome: "Casa do Lago",
  status: "SOLICITADA",
  origem: "WHATSAPP",
  checkin: "2099-11-20",
  checkout: "2099-11-23",
  hospedes: 7,
  hospede: { nome: "Maria Silva", email: "maria@exemplo.com", telefone: "+5511999999999" },
  valores: { totalCentavos: 220_000, descontoCentavos: 0 },
  expiraEm: "2099-10-03T12:00:00-03:00",
  criadoEm: "2026-10-01T12:00:00-03:00",
  ...extra,
});

const espera = (extra: Partial<EntradaDaFilaDoAdmin> = {}): EntradaDaFilaDoAdmin => ({
  esperaId: "01HQESPERA0000000000000AAA",
  casaId: "C1",
  casaNome: "Casa do Lago",
  status: "AGUARDANDO",
  checkin: "2099-11-20",
  checkout: "2099-11-22",
  hospedes: 4,
  hospede: { nome: "João Souza", email: "joao@exemplo.com", telefone: "+5511988887777" },
  expiraEm: "2099-11-20T02:00:00-03:00",
  criadoEm: "2026-10-01T13:00:00-03:00",
  precisaAvisar: false,
  ...extra,
});

const PENDENTE = reserva();
const CONFIRMADA = reserva({ reservaId: "01HQRESERVA00000000000BBBB", status: "CONFIRMADA", checkin: "2099-12-01", checkout: "2099-12-03", hospede: { nome: "Pedro Alves", email: "p@x.com", telefone: "+5511977776666" }, expiraEm: undefined });
const RECUSADA = reserva({ reservaId: "01HQRESERVA00000000000CCCC", status: "RECUSADA", motivoInterno: "Período comprometido", checkin: "2099-09-01", checkout: "2099-09-03" });

let raiz: HTMLElement;
const texto = () => raiz.textContent ?? "";

const carga = (reservas: ReservaDoAdmin[], fila: EntradaDaFilaDoAdmin[] = []): Rota => (c) => {
  if (c.metodo === "GET" && c.caminho === "/api/admin/reservas") return json({ reservas });
  if (c.metodo === "GET" && c.caminho === "/api/admin/fila") return json({ fila });
  return undefined;
};

async function abrir(caminho: string): Promise<void> {
  window.history.replaceState(null, "", caminho);
  render(h(AppAdmin, {}), raiz);
  await esperar(() => !texto().includes("Carregando") && !texto().includes("Entrando"), () => `Texto atual: "${texto()}"`);
}

/** Os campos moram dentro de um `<label>`: acha-se pelo texto do rótulo e dispara `input` como o navegador. */
function digitarEm(rotulo: string, valor: string): void {
  const label = [...raiz.querySelectorAll("label")].find((l) => (l.textContent ?? "").includes(rotulo));
  const campo = label?.querySelector("input");
  if (campo === null || campo === undefined) throw new Error(`Não há campo "${rotulo}". Texto: ${texto()}`);
  campo.value = valor;
  campo.dispatchEvent(new Event("input", { bubbles: true }));
}

const posts = (chamadas: ChamadaDeRede[], fim: string) => chamadas.filter((c) => c.metodo === "POST" && c.caminho.endsWith(fim));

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

describe("reservas", () => {
  it("abre em Pendentes, com o contador de cada aba, e troca de aba", async () => {
    simularRede([carga([PENDENTE, CONFIRMADA, RECUSADA])]);
    await abrir("/admin/reservas");
    expect(texto()).toContain("Pendentes (1)");
    expect(texto()).toContain("Confirmadas (1)");
    expect(texto()).toContain("Encerradas (1)");
    expect(texto()).toContain("Maria Silva");
    expect(texto()).not.toContain("Pedro Alves");

    botao(raiz, "Confirmadas").click();
    await assentar();
    expect(texto()).toContain("Pedro Alves");
    botao(raiz, "Encerradas").click();
    await assentar();
    expect(texto()).toContain("Período comprometido");
  });

  it("cada reserva traz o link para falar com o hóspede pelo WhatsApp", async () => {
    simularRede([carga([PENDENTE])]);
    await abrir("/admin/reservas");
    const link = [...raiz.querySelectorAll("a")].find((a) => a.textContent === "Falar no WhatsApp");
    expect(link?.getAttribute("href")).toContain("https://wa.me/5511999999999");
  });

  it("avisa quantas pessoas aguardam na fila das mesmas datas", async () => {
    simularRede([carga([PENDENTE], [espera(), espera({ esperaId: "01HQESPERA0000000000000BBB", casaId: "OUTRA" })])]);
    await abrir("/admin/reservas");
    expect(texto()).toContain("1 pessoa aguarda na fila por estas datas");
  });

  it("sem reservas, diz isso", async () => {
    simularRede([carga([])]);
    await abrir("/admin/reservas");
    expect(texto()).toContain("Nenhuma reserva aqui.");
  });

  it("confirmar com desconto: envia em centavos, avisa que não há e-mail e recarrega a lista", async () => {
    let confirmada = false;
    const chamadas = simularRede([
      (c) =>
        c.metodo === "POST" && c.caminho.endsWith("/confirmar")
          ? ((confirmada = true), json({ reserva: { ...PENDENTE, status: "CONFIRMADA" }, filaParaAvisar: 1, emailEnviado: false, avisoEmail: "O envio de e-mails ainda não está ativo: avise o hóspede pelo WhatsApp." }))
          : undefined,
      (c) => (c.metodo === "GET" && c.caminho === "/api/admin/reservas" ? json({ reservas: [confirmada ? { ...PENDENTE, status: "CONFIRMADA" } : PENDENTE] }) : undefined),
      carga([], [espera()]),
    ]);
    await abrir("/admin/reservas");
    botao(raiz, "Confirmar").click();
    await assentar();
    expect(texto()).toContain("Confirmar bloqueia as datas na hora.");
    expect(texto()).toContain("Há 1 pessoa na fila destas datas");
    expect(texto()).toContain("ficam na tela Fila até você avisar");


    digitarEm("Desconto combinado", "200");
    digitarEm("Observação interna", "Pix hoje");
    await assentar();
    botao(raiz, "Confirmar reserva").click();
    await esperar(() => texto().includes("Reserva confirmada."), () => texto());

    expect(posts(chamadas, "/confirmar")[0]?.corpo).toEqual({ descontoCentavos: 20_000, observacaoInterna: "Pix hoje" });
    expect(texto()).toContain("1 pessoa estava na fila destas datas e precisa ser avisada pelo WhatsApp");
    expect([...raiz.querySelectorAll("a")].some((a) => a.textContent === "Ver a fila e avisar")).toBe(true);
    expect(texto()).toContain("O envio de e-mails ainda não está ativo");
    // Recarregou: a reserva saiu de Pendentes. A recarga termina depois do aviso de sucesso,
    // então é preciso esperar por ela (numa máquina lenta, como a do CI, ela ainda não chegou).
    await esperar(() => texto().includes("Pendentes (0)"), () => texto());
  });

  it("desconto que não é dinheiro: não vai ao servidor e explica", async () => {
    const chamadas = simularRede([carga([PENDENTE])]);
    await abrir("/admin/reservas");
    botao(raiz, "Confirmar").click();
    await assentar();
    digitarEm("Desconto combinado", "muito");
    await assentar();
    botao(raiz, "Confirmar reserva").click();
    await assentar();
    expect(posts(chamadas, "/confirmar")).toHaveLength(0);
    expect(texto()).toContain("Informe um valor em reais");
  });

  it("datas tomadas por outra reserva (E3): mostra a mensagem do servidor e mantém o pedido na lista", async () => {
    simularRede([
      (c) => (c.metodo === "POST" && c.caminho.endsWith("/confirmar") ? erroDeApi(409, "DATAS_INDISPONIVEIS", "Esta solicitação expirou e as datas foram tomadas por outra reserva. Veja a agenda.") : undefined),
      carga([PENDENTE]),
    ]);
    await abrir("/admin/reservas");
    botao(raiz, "Confirmar").click();
    await assentar();
    botao(raiz, "Confirmar reserva").click();
    await esperar(() => texto().includes("foram tomadas por outra reserva"), () => texto());
    expect(texto()).toContain("Maria Silva");
  });

  it("recusar exige o motivo e o envia", async () => {
    const chamadas = simularRede([
      (c) => (c.metodo === "POST" && c.caminho.endsWith("/recusar") ? json({ reserva: { ...PENDENTE, status: "RECUSADA" }, emailEnviado: false, avisoEmail: null }) : undefined),
      carga([PENDENTE]),
    ]);
    await abrir("/admin/reservas");
    botao(raiz, "Recusar").click();
    await assentar();
    botao(raiz, "Recusar pedido").click();
    await assentar();
    expect(posts(chamadas, "/recusar")).toHaveLength(0);
    expect(texto()).toContain("Informe o motivo");

    digitarEm("Motivo", "Período comprometido");
    await assentar();
    botao(raiz, "Recusar pedido").click();
    await esperar(() => posts(chamadas, "/recusar").length === 1, () => texto());
    expect(posts(chamadas, "/recusar")[0]?.corpo).toEqual({ motivo: "Período comprometido" });
  });

  it("estender o prazo manda as horas escolhidas", async () => {
    const chamadas = simularRede([
      (c) => (c.metodo === "POST" && c.caminho.endsWith("/estender-prazo") ? json({ reserva: PENDENTE, emailEnviado: false, avisoEmail: null }) : undefined),
      carga([PENDENTE]),
    ]);
    await abrir("/admin/reservas");
    botao(raiz, "Prazo +48 horas").click();
    await esperar(() => posts(chamadas, "/estender-prazo").length === 1, () => texto());
    expect(posts(chamadas, "/estender-prazo")[0]?.corpo).toEqual({ horasAdicionais: 48 });
  });

  it("cancelar uma confirmada pede o motivo e usa a rota de cancelamento", async () => {
    const chamadas = simularRede([
      (c) => (c.metodo === "POST" && c.caminho.endsWith("/cancelar") ? json({ reserva: { ...CONFIRMADA, status: "CANCELADA" }, emailEnviado: false, avisoEmail: null }) : undefined),
      carga([CONFIRMADA]),
    ]);
    await abrir("/admin/reservas");
    botao(raiz, "Confirmadas").click();
    await assentar();
    botao(raiz, "Cancelar reserva").click();
    await assentar();
    digitarEm("Motivo", "Hóspede desistiu");
    await assentar();
    botao(raiz, "Cancelar reserva").click(); // o botão do formulário
    await esperar(() => posts(chamadas, "/cancelar").length === 1, () => texto());
    expect(posts(chamadas, "/cancelar")[0]?.corpo).toEqual({ motivo: "Hóspede desistiu", solicitadoPeloHospede: false });
  });

  it("falha do servidor: erro com saída, sem perder o pedido da lista", async () => {
    simularRede([(c) => (c.metodo === "POST" ? json({}, 500) : undefined), carga([PENDENTE])]);
    await abrir("/admin/reservas");
    botao(raiz, "Prazo +24 horas").click();
    await esperar(() => texto().includes("Não conseguimos falar com o servidor"), () => texto());
    expect(texto()).toContain("Maria Silva");
  });
});

describe("fila", () => {
  it("lista quem espera, por posição, com o link do WhatsApp", async () => {
    simularRede([carga([], [espera(), espera({ esperaId: "01HQESPERA0000000000000BBB", criadoEm: "2026-10-02T10:00:00-03:00", hospede: { nome: "Ana Lima", email: "a@x.com", telefone: "+5511966665555" } })])]);
    await abrir("/admin/fila");
    expect(texto()).toContain("1º da fila");
    expect(texto()).toContain("2º da fila");
    expect(texto()).toContain("Ana Lima");
    expect([...raiz.querySelectorAll("a")].some((a) => (a.getAttribute("href") ?? "").startsWith("https://wa.me/5511988887777"))).toBe(true);
  });

  it("quem precisa ser avisado vem primeiro, destacado, e 'Já avisei' o tira da fila", async () => {
    const chamadas = simularRede([
      (c) => (c.metodo === "DELETE" && c.caminho.startsWith("/api/admin/fila/") ? json({ entrada: espera({ status: "ENCERRADA" }) }) : undefined),
      carga([], [
        espera({ esperaId: "01HQESPERA0000000000000BBB", criadoEm: "2026-10-01T09:00:00-03:00", hospede: { nome: "Ana Lima", email: "a@x.com", telefone: "+5511966665555" } }),
        espera({ precisaAvisar: true }),
      ]),
    ]);
    await abrir("/admin/fila");
    expect(texto()).toContain("1 pessoa precisa ser avisada");
    expect(texto().indexOf("João Souza")).toBeLessThan(texto().indexOf("Ana Lima")); // quem precisa avisar primeiro
    expect(texto()).toContain("Avise João pelo WhatsApp");
    expect(texto()).toContain("1º da fila"); // a posição de quem segue esperando ignora quem já perdeu as datas

    botao(raiz, "Já avisei").click();
    await assentar();
    expect(chamadas.filter((c) => c.metodo === "DELETE")).toHaveLength(0);
    botao(raiz, "Sim, já avisei").click();
    await esperar(() => !texto().includes("João Souza"), () => texto());
    expect(chamadas.filter((c) => c.metodo === "DELETE")[0]?.caminho).toBe("/api/admin/fila/01HQESPERA0000000000000AAA");
    expect(texto()).toContain("Ana Lima");
  });

  it("fila vazia", async () => {
    simularRede([carga([], [])]);
    await abrir("/admin/fila");
    expect(texto()).toContain("Ninguém na fila de espera.");
  });

  it("remover pede confirmação e tira a pessoa da lista", async () => {
    const chamadas = simularRede([
      (c) => (c.metodo === "DELETE" && c.caminho.startsWith("/api/admin/fila/") ? json({ entrada: espera({ status: "ENCERRADA" }) }) : undefined),
      carga([], [espera()]),
    ]);
    await abrir("/admin/fila");
    botao(raiz, "Remover da fila").click();
    await assentar();
    expect(chamadas.filter((c) => c.metodo === "DELETE")).toHaveLength(0); // ainda não: pediu confirmação
    expect(texto()).toContain("A pessoa não é avisada");
    botao(raiz, "Remover").click();
    await esperar(() => texto().includes("Ninguém na fila de espera."), () => texto());
    expect(chamadas.filter((c) => c.metodo === "DELETE")[0]?.caminho).toBe("/api/admin/fila/01HQESPERA0000000000000AAA");
  });
});
