import { describe, expect, it } from "vitest";

import {
  calcularJanela,
  dataPorExtenso,
  ehDiaDeSaida,
  estadoDoDia,
  gerarSemanas,
  lerSelecaoDaUrl,
  modoDaSelecao,
  podeClicar,
  primeiraConsulta,
  primeiroDiaDoMes,
  proximaConsulta,
  resolverClique,
  rotuloDoDia,
  ultimoDiaDoMes,
  type ContextoDoCalendario,
} from "../src/lib/calendario";

const HOJE = "2026-11-01";
const JANELA = calcularJanela(HOJE, 1, 12);

/** `null` = nada carregado ainda (um `undefined` aqui acionaria o valor padrão). */
function contexto(
  ocupadas: string[],
  carregadoAte: string | null = "2027-01-31",
  reservadas: string[] = [],
): ContextoDoCalendario {
  return {
    ocupadas: new Set(ocupadas),
    reservadas: new Set(reservadas),
    janela: JANELA,
    carregadoAte: carregadoAte ?? undefined,
  };
}

// Reserva existente: check-in 17, check-out 20 → noites 17, 18 e 19 ocupadas.
const OCUPADAS = ["2026-11-17", "2026-11-18", "2026-11-19"];

describe("janela de reserva (RN5)", () => {
  it("vai de hoje + antecedência até hoje + janela em meses", () => {
    expect(JANELA).toEqual({ primeiroCheckin: "2026-11-02", ultimoCheckin: "2027-11-01" });
  });

  it("datas fora da janela não são selecionáveis", () => {
    const c = contexto([], "2028-01-01");
    expect(estadoDoDia("2026-11-01", c)).toBe("FORA_DA_JANELA"); // hoje: falta a antecedência
    expect(estadoDoDia("2026-11-02", c)).toBe("LIVRE");
    expect(estadoDoDia("2027-11-02", c)).toBe("FORA_DA_JANELA");
    expect(podeClicar("2026-10-15", {}, c)).toBe(false);
  });
});

describe("grade do mês", () => {
  it("novembro de 2026 começa num domingo e tem semanas completas de 7 células", () => {
    const semanas = gerarSemanas("2026-11-01");
    expect(semanas[0]?.[0]).toBe("2026-11-01"); // 1/11/2026 é domingo
    expect(semanas.every((semana) => semana.length === 7)).toBe(true);
    expect(semanas.flat().filter((dia) => dia !== null)).toHaveLength(30);
  });

  it("recua as células vazias até o dia da semana certo", () => {
    const semanas = gerarSemanas("2026-12-01"); // terça-feira
    expect(semanas[0]?.slice(0, 2)).toEqual([null, null]);
    expect(semanas[0]?.[2]).toBe("2026-12-01");
  });

  it("não tem um dia 29 em fevereiro de ano comum, mas tem em ano bissexto", () => {
    expect(gerarSemanas("2027-02-01").flat()).not.toContain("2027-02-29");
    expect(gerarSemanas("2028-02-01").flat()).toContain("2028-02-29");
  });

  it("primeiro e último dia do mês", () => {
    expect(primeiroDiaDoMes("2026-11-20")).toBe("2026-11-01");
    expect(ultimoDiaDoMes("2026-11-20")).toBe("2026-11-30");
    expect(ultimoDiaDoMes("2028-02-10")).toBe("2028-02-29");
  });
});

describe("falha fecha (E1/E2)", () => {
  it("sem disponibilidade carregada nenhum dia é clicável", () => {
    const sem = contexto([], null);
    expect(podeClicar("2026-11-20", {}, sem)).toBe(false);
    expect(podeClicar("2026-11-20", { checkin: "2026-11-18" }, sem)).toBe(false);
  });

  it("depois do último dia carregado, nada é clicável", () => {
    const parcial = contexto([], "2026-12-31");
    expect(podeClicar("2026-12-31", {}, parcial)).toBe(true);
    expect(podeClicar("2027-01-01", {}, parcial)).toBe(false);
  });
});

describe("dia de transição (RN6)", () => {
  const c = contexto(OCUPADAS);

  it("o dia do check-out da reserva existente é livre para novo check-in", () => {
    expect(estadoDoDia("2026-11-20", c)).toBe("LIVRE");
    expect(podeClicar("2026-11-20", {}, c)).toBe(true);
    expect(ehDiaDeSaida("2026-11-20", c)).toBe(true);
  });

  it("o último dia ocupado (19) não pode ser check-in", () => {
    expect(estadoDoDia("2026-11-19", c)).toBe("OCUPADO");
    expect(podeClicar("2026-11-19", {}, c)).toBe(false);
  });

  it("um dia livre qualquer não é dia de saída", () => {
    expect(ehDiaDeSaida("2026-11-25", c)).toBe(false);
    expect(ehDiaDeSaida("2026-11-17", c)).toBe(false);
  });

  it("o dia 17 (primeira noite ocupada) pode ser a SAÍDA de quem entrou no 15", () => {
    const resultado = resolverClique({ checkin: "2026-11-15" }, "2026-11-17", c);
    expect(resultado.selecao).toEqual({ checkin: "2026-11-15", checkout: "2026-11-17" });
    expect(resultado.aviso).toBeUndefined();
  });
});

describe("seleção do intervalo", () => {
  const c = contexto(OCUPADAS);

  it("primeiro toque vira check-in; segundo, check-out", () => {
    const um = resolverClique({}, "2026-11-23", c);
    expect(um.selecao).toEqual({ checkin: "2026-11-23" });
    expect(resolverClique(um.selecao, "2026-11-26", c).selecao).toEqual({
      checkin: "2026-11-23",
      checkout: "2026-11-26",
    });
  });

  it("A1: segundo toque antes do check-in recomeça com a nova data", () => {
    const r = resolverClique({ checkin: "2026-11-25" }, "2026-11-22", c);
    expect(r.selecao).toEqual({ checkin: "2026-11-22" });
  });

  it("A2: segundo toque igual ao check-in é ignorado", () => {
    const antes = { checkin: "2026-11-25" };
    expect(resolverClique(antes, "2026-11-25", c).selecao).toEqual(antes);
  });

  it("A3: intervalo que atravessa noite ocupada é recusado com aviso e reinicia", () => {
    const r = resolverClique({ checkin: "2026-11-15" }, "2026-11-22", c);
    expect(r.selecao).toEqual({});
    expect(r.aviso).toBe("OCUPADO_NO_PERIODO");
  });

  it("depois de um intervalo completo, um novo toque começa outro", () => {
    const completo = { checkin: "2026-11-23", checkout: "2026-11-26" };
    expect(resolverClique(completo, "2026-11-28", c).selecao).toEqual({ checkin: "2026-11-28" });
  });

  it("dia que não pode ser check-in não muda a seleção", () => {
    expect(resolverClique({}, "2026-11-18", c).selecao).toEqual({});
  });

  it("recomeçar com uma data ocupada antes do check-in é ignorado", () => {
    const antes = { checkin: "2026-11-25" };
    expect(resolverClique(antes, "2026-11-18", c).selecao).toEqual(antes);
  });
});

describe("carregamento em pedaços (acumular, não substituir)", () => {
  it("a primeira consulta vai de hoje a hoje + 3 meses", () => {
    expect(primeiraConsulta("2026-11-01")).toEqual({ de: "2026-11-01", ate: "2027-02-01" });
  });

  it("a próxima continua exatamente onde a anterior parou, sem buraco nem sobreposição", () => {
    expect(proximaConsulta("2027-02-01", "2027-04-30")).toEqual({ de: "2027-02-02", ate: "2027-05-02" });
  });

  it("não busca de novo o que já está coberto (voltar de mês é grátis)", () => {
    expect(proximaConsulta("2027-02-01", "2027-01-31")).toBeUndefined();
    expect(proximaConsulta("2027-02-01", "2027-02-01")).toBeUndefined();
  });

  it("cada pedaço respeita o limite de 13 meses da API", () => {
    const { de, ate } = proximaConsulta("2026-11-30", "2030-01-01") ?? { de: "", ate: "" };
    expect(Date.parse(ate) - Date.parse(de)).toBeLessThan(13 * 31 * 86_400_000);
  });
});

describe("URL pré-selecionada (A5)", () => {
  it("lê checkin e checkout válidos", () => {
    expect(lerSelecaoDaUrl("?checkin=2026-11-20&checkout=2026-11-23")).toEqual({
      checkin: "2026-11-20",
      checkout: "2026-11-23",
    });
  });

  it.each([
    "",
    "?checkin=2026-11-20",
    "?checkin=2026-11-23&checkout=2026-11-20", // ordem invertida
    "?checkin=2026-11-20&checkout=2026-11-20", // zero noite
    "?checkin=2026-02-30&checkout=2026-03-03", // data inexistente
    "?checkin=amanhã&checkout=depois",
    "?checkin=2026-11-20&checkout=<script>",
  ])("%s vira sem seleção", (consulta) => {
    expect(lerSelecaoDaUrl(consulta)).toEqual({});
  });
});

describe("textos acessíveis", () => {
  it("data por extenso em pt-BR", () => {
    expect(dataPorExtenso("2026-11-20")).toBe("20 de novembro de 2026");
    expect(dataPorExtenso("2026-03-05")).toBe("5 de março de 2026");
  });

  it("rótulo da célula informa a situação sem depender de cor", () => {
    expect(rotuloDoDia("2026-11-20", "OCUPADO", false)).toBe("20 de novembro de 2026, indisponível");
    expect(rotuloDoDia("2026-11-20", "LIVRE", true)).toBe("20 de novembro de 2026, disponível, selecionado");
    expect(rotuloDoDia("2026-11-20", "FORA_DA_JANELA", false)).toContain("fora do período");
  });
});

describe("noites reservadas (ADR-014): três estados", () => {
  // 20, 21 e 22 reservadas por outra pessoa; 17 a 19 ocupadas de forma firme.
  const c = contexto(OCUPADAS, "2027-01-31", ["2026-11-20", "2026-11-21", "2026-11-22"]);

  it("a noite reservada tem estado próprio, distinto de livre e de ocupado", () => {
    expect(estadoDoDia("2026-11-21", c)).toBe("RESERVADO");
    expect(estadoDoDia("2026-11-18", c)).toBe("OCUPADO");
    expect(estadoDoDia("2026-11-25", c)).toBe("LIVRE");
  });

  it("se a mesma noite vier nas duas listas, vale ocupado", () => {
    expect(estadoDoDia("2026-11-18", contexto(OCUPADAS, "2027-01-31", ["2026-11-18"]))).toBe("OCUPADO");
  });

  it("noite reservada recebe clique (é o caminho da fila); ocupada não", () => {
    expect(podeClicar("2026-11-21", {}, c)).toBe(true);
    expect(podeClicar("2026-11-18", {}, c)).toBe(false);
  });

  it("escolhendo a saída, uma data reservada serve", () => {
    expect(podeClicar("2026-11-22", { checkin: "2026-11-20" }, c)).toBe(true);
  });

  it("um intervalo que passa por noites reservadas é aceito", () => {
    const r = resolverClique({ checkin: "2026-11-20" }, "2026-11-23", c);
    expect(r.aviso).toBeUndefined();
    expect(r.selecao).toEqual({ checkin: "2026-11-20", checkout: "2026-11-23" });
  });

  it("um intervalo que passa por noite ocupada continua recusado", () => {
    const r = resolverClique({ checkin: "2026-11-15" }, "2026-11-18", c);
    expect(r.aviso).toBe("OCUPADO_NO_PERIODO");
  });

  it("o dia depois de uma noite reservada é dia de saída (livre, mas a noite anterior está tomada)", () => {
    expect(ehDiaDeSaida("2026-11-23", c)).toBe(true);
  });

  it("modo da seleção: reservar quando tudo livre, fila quando alguma noite está reservada", () => {
    expect(modoDaSelecao({ checkin: "2026-11-25", checkout: "2026-11-27" }, c)).toBe("RESERVAR");
    expect(modoDaSelecao({ checkin: "2026-11-20", checkout: "2026-11-22" }, c)).toBe("FILA");
    expect(modoDaSelecao({ checkin: "2026-11-22", checkout: "2026-11-25" }, c)).toBe("FILA");
    // O dia da saída não conta: sair no dia 20 não toca a noite do dia 20.
    expect(modoDaSelecao({ checkin: "2026-11-23", checkout: "2026-11-25" }, c)).toBe("RESERVAR");
    expect(modoDaSelecao({ checkin: "2026-11-18" }, c)).toBeUndefined();
    expect(modoDaSelecao({}, c)).toBeUndefined();
  });

  it("o rótulo de acessibilidade diz que está aguardando confirmação", () => {
    expect(rotuloDoDia("2026-11-21", "RESERVADO", false)).toBe("21 de novembro de 2026, reservado, aguardando confirmação");
  });
});
