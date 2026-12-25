/**
 * Regras da tela de bloqueios (UC-A05) que não dependem da tela: validação do que o admin escolheu,
 * a confirmação visual das noites, a tradução dos conflitos e o envio de um bloqueio por casa.
 */
import { describe, expect, it, vi } from "vitest";

import { ErroAdmin, type BloqueioCriado, type ConflitoDeBloqueio } from "../src/lib/admin/apiAdmin";
import {
  MAX_NOITES_BLOQUEIO,
  analisarBloqueio,
  conflitosDoErro,
  enviarBloqueios,
  formularioDeBloqueioVazio,
  periodoPorExtenso,
  podeIgnorarNoitesBloqueadas,
  resumoDasNoites,
  textoDeNoites,
  textoDoConflito,
  type FormularioDeBloqueio,
} from "../src/lib/admin/formularioBloqueio";

const HOJE = "2026-11-01";
const CASA = "01HQAAAAAAAAAAAAAAAAAAAAAA";

const valido = (extra: Partial<FormularioDeBloqueio> = {}): FormularioDeBloqueio => ({
  casaIds: [CASA],
  inicio: "2026-12-10",
  fim: "2026-12-15",
  motivo: "Manutenção da bomba d'água",
  ...extra,
});

describe("analisarBloqueio", () => {
  it("10 a 15 são 6 noites, com o último dia incluído (RN1)", () => {
    const analise = analisarBloqueio(valido(), HOJE);
    expect(analise.noites).toEqual(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"]);
    expect(analise.podeEnviar).toBe(true);
    expect(analise.erros).toEqual({});
    expect(analise.faltando).toEqual({});
  });

  it("uma única noite (A1)", () => {
    const analise = analisarBloqueio(valido({ fim: "2026-12-10" }), HOJE);
    expect(analise.noites).toEqual(["2026-12-10"]);
    expect(analise.podeEnviar).toBe(true);
  });

  it("fim antes do início é erro no campo do fim (E1) e não calcula noites", () => {
    const analise = analisarBloqueio(valido({ inicio: "2026-12-15", fim: "2026-12-10" }), HOJE);
    expect(analise.erros.fim).toBe("A data final não pode ser anterior à de início.");
    expect(analise.noites).toEqual([]);
    expect(analise.podeEnviar).toBe(false);
  });

  it("fim um dia antes do início também é erro (e não quebra ao calcular as noites)", () => {
    const analise = analisarBloqueio(valido({ inicio: "2026-12-10", fim: "2026-12-09" }), HOJE);
    expect(analise.erros.fim).toBe("A data final não pode ser anterior à de início.");
    expect(analise.noites).toEqual([]);
  });

  it("60 noites é o limite aceito; 61 não (RN3, E4)", () => {
    const umMes = analisarBloqueio(valido({ inicio: "2026-12-01", fim: "2026-12-30" }), HOJE);
    expect(umMes.noites).toHaveLength(30);

    const noLimite = analisarBloqueio(valido({ inicio: "2026-12-01", fim: "2027-01-29" }), HOJE);
    expect(noLimite.noites).toHaveLength(MAX_NOITES_BLOQUEIO);
    expect(noLimite.podeEnviar).toBe(true);

    const acima = analisarBloqueio(valido({ inicio: "2026-12-01", fim: "2027-01-30" }), HOJE);
    expect(acima.erros.fim).toBe(
      "Bloqueie em períodos de até 60 noites. Este tem 61; divida em dois ou mais bloqueios.",
    );
    expect(acima.noites).toEqual([]);
    expect(acima.podeEnviar).toBe(false);
  });

  it("um ano inteiro não gera milhares de datas: só orienta", () => {
    const analise = analisarBloqueio(valido({ inicio: "2026-01-01", fim: "2099-12-31" }), HOJE);
    expect(analise.noites).toEqual([]);
    expect(analise.erros.fim).toContain("divida em dois ou mais bloqueios");
  });

  it("campos vazios ficam em 'faltando' (só aparecem depois de tentar enviar), não em 'erros'", () => {
    const analise = analisarBloqueio(formularioDeBloqueioVazio(), HOJE);
    expect(analise.erros).toEqual({});
    expect(Object.keys(analise.faltando).sort()).toEqual(["casaIds", "fim", "inicio", "motivo"]);
    expect(analise.podeEnviar).toBe(false);
  });

  it("data que não existe no calendário é erro, não 'faltando'", () => {
    const analise = analisarBloqueio(valido({ inicio: "2026-02-30" }), HOJE);
    expect(analise.erros.inicio).toBe("Data de início inválida.");
    expect(analise.noites).toEqual([]);
    expect(analise.podeEnviar).toBe(false);
  });

  it("sem casa não envia", () => {
    const analise = analisarBloqueio(valido({ casaIds: [] }), HOJE);
    expect(analise.faltando.casaIds).toBe("Escolha ao menos uma casa.");
    expect(analise.podeEnviar).toBe(false);
  });

  describe("motivo (RN6)", () => {
    it("espaços não valem como motivo", () => {
      expect(analisarBloqueio(valido({ motivo: "     " }), HOJE).faltando.motivo).toBe("Informe o motivo (uso interno).");
    });
    it("2 caracteres é curto; 3 serve", () => {
      expect(analisarBloqueio(valido({ motivo: "ab" }), HOJE).erros.motivo).toBe("O motivo precisa de pelo menos 3 caracteres.");
      expect(analisarBloqueio(valido({ motivo: "abc" }), HOJE).podeEnviar).toBe(true);
    });
    it("os espaços das pontas não contam", () => {
      expect(analisarBloqueio(valido({ motivo: "  ab  " }), HOJE).erros.motivo).toBeDefined();
    });
    it("200 caracteres serve; 201 não", () => {
      expect(analisarBloqueio(valido({ motivo: "a".repeat(200) }), HOJE).podeEnviar).toBe(true);
      expect(analisarBloqueio(valido({ motivo: "a".repeat(201) }), HOJE).erros.motivo).toBe(
        "O motivo pode ter no máximo 200 caracteres.",
      );
    });
  });

  describe("bloqueio no passado (A5)", () => {
    it("começar antes de hoje é permitido, com aviso", () => {
      const analise = analisarBloqueio(valido({ inicio: "2026-10-30", fim: "2026-11-02" }), HOJE);
      expect(analise.noPassado).toBe(true);
      expect(analise.podeEnviar).toBe(true);
    });
    it("começar hoje não é passado", () => {
      expect(analisarBloqueio(valido({ inicio: HOJE, fim: "2026-11-02" }), HOJE).noPassado).toBe(false);
    });
    it("sem data de início não há aviso", () => {
      expect(analisarBloqueio(valido({ inicio: "" }), HOJE).noPassado).toBe(false);
    });
  });
});

describe("textos do período", () => {
  it("textoDeNoites", () => {
    expect(textoDeNoites(1)).toBe("1 noite");
    expect(textoDeNoites(6)).toBe("6 noites");
  });

  it("resumoDasNoites lista os dias: '10, 11, 12, 13, 14, 15'", () => {
    const { noites } = analisarBloqueio(valido(), HOJE);
    expect(resumoDasNoites(noites)).toBe("10, 11, 12, 13, 14, 15");
  });

  it("atravessando o mês, cada dia leva o mês (30, 31, 01 enganaria)", () => {
    const { noites } = analisarBloqueio(valido({ inicio: "2026-12-30", fim: "2027-01-02" }), HOJE);
    expect(resumoDasNoites(noites)).toBe("30/12, 31/12, 01/01, 02/01");
  });

  it("14 noites ainda são listadas; 15 viram 'de X a Y'", () => {
    const quatorze = analisarBloqueio(valido({ inicio: "2026-12-01", fim: "2026-12-14" }), HOJE).noites;
    expect(resumoDasNoites(quatorze)).toBe("01, 02, 03, 04, 05, 06, 07, 08, 09, 10, 11, 12, 13, 14");
    const quinze = analisarBloqueio(valido({ inicio: "2026-12-01", fim: "2026-12-15" }), HOJE).noites;
    expect(resumoDasNoites(quinze)).toBe("de 01/12/2026 a 15/12/2026");
  });

  it("sem noites, sem texto", () => {
    expect(resumoDasNoites([])).toBe("");
  });

  it("periodoPorExtenso", () => {
    expect(periodoPorExtenso("2026-12-10", "2026-12-10")).toBe("10/12/2026");
    expect(periodoPorExtenso("2026-12-10", "2026-12-15")).toBe("10 a 15/12/2026");
    expect(periodoPorExtenso("2026-12-28", "2027-01-03")).toBe("28/12/2026 a 03/01/2027");
  });
});

describe("conflitos", () => {
  const reserva = (status: "SOLICITADA" | "CONFIRMADA"): ConflitoDeBloqueio => ({ data: "2026-12-12", tipo: "RESERVA", reservaId: "r1", status });

  it("cada tipo tem sua frase", () => {
    expect(textoDoConflito(reserva("CONFIRMADA"))).toBe("12/12/2026: reserva confirmada");
    expect(textoDoConflito(reserva("SOLICITADA"))).toBe("12/12/2026: reserva solicitada");
    expect(textoDoConflito({ data: "2026-12-13", tipo: "EXTERNO", canal: "AIRBNB" })).toBe(
      "13/12/2026: reserva de outra plataforma (Airbnb)",
    );
    expect(textoDoConflito({ data: "2026-12-13", tipo: "EXTERNO", canal: "OUTRO" })).toBe(
      "13/12/2026: reserva de outra plataforma (OUTRO)",
    );
    expect(textoDoConflito({ data: "2026-12-14", tipo: "BLOQUEIO", bloqueioId: "b1" })).toBe("14/12/2026: já bloqueada");
  });

  it("conflitosDoErro lê o detalhe do 409 e ignora o que não tem a forma esperada", () => {
    const erro = new ErroAdmin("CONFLITO", 409, {
      erro: "DATAS_INDISPONIVEIS",
      mensagem: "Há reservas.",
      detalhes: { conflitos: [reserva("CONFIRMADA"), { data: "ontem", tipo: "RESERVA" }, { data: "2026-12-13", tipo: "OUTRA" }, null, "x"] },
    });
    expect(conflitosDoErro(erro)).toEqual([reserva("CONFIRMADA")]);
  });

  it("sem detalhe, ou erro de outro tipo, não há conflitos", () => {
    expect(conflitosDoErro(new ErroAdmin("CONFLITO", 409, { erro: "X", mensagem: "m", detalhes: {} }))).toEqual([]);
    expect(conflitosDoErro(new ErroAdmin("CONFLITO", 409))).toEqual([]);
    expect(conflitosDoErro(new Error("x"))).toEqual([]);
  });

  describe("podeIgnorarNoitesBloqueadas (A6)", () => {
    const bloqueada = (data: string): ConflitoDeBloqueio => ({ data, tipo: "BLOQUEIO", bloqueioId: "b1" });
    it("só bloqueios e sobra noite livre: pode", () => {
      expect(podeIgnorarNoitesBloqueadas([bloqueada("2026-12-12")], 6)).toBe(true);
    });
    it("todas as noites já bloqueadas: não há o que criar", () => {
      expect(podeIgnorarNoitesBloqueadas([bloqueada("2026-12-12"), bloqueada("2026-12-13")], 2)).toBe(false);
    });
    it("com reserva no meio: nunca (RN4)", () => {
      expect(podeIgnorarNoitesBloqueadas([bloqueada("2026-12-12"), reserva("CONFIRMADA")], 6)).toBe(false);
    });
    it("sem conflitos informados: não", () => {
      expect(podeIgnorarNoitesBloqueadas([], 6)).toBe(false);
    });
  });
});

describe("enviarBloqueios (A2: um bloqueio por casa)", () => {
  const dados = { inicio: "2026-12-10", fim: "2026-12-15", motivo: "Reforma" };
  const criadoPara = (casaId: string): BloqueioCriado => ({
    bloqueioId: `b-${casaId}`,
    casaId,
    inicio: dados.inicio,
    fim: dados.fim,
    motivo: dados.motivo,
    noites: [],
    totalNoites: 6,
    noitesIgnoradas: [],
    criadoEm: "2026-11-01T10:00:00-03:00",
    criadoPor: "sub",
    avisos: [],
  });
  const conflito409 = new ErroAdmin("CONFLITO", 409, {
    erro: "DATAS_INDISPONIVEIS",
    mensagem: "Há reservas nesse período. Cancele a reserva antes de bloquear.",
    detalhes: { conflitos: [{ data: "2026-12-12", tipo: "RESERVA", reservaId: "r", status: "CONFIRMADA" }] },
  });

  it("cria um por casa, na ordem pedida", async () => {
    const criar = vi.fn(async (casaId: string) => criadoPara(casaId));
    const resultados = await enviarBloqueios(criar, ["A", "B", "C"], dados);
    expect(criar.mock.calls.map(([casaId]) => casaId)).toEqual(["A", "B", "C"]);
    expect(resultados.map((r) => r.estado)).toEqual(["criado", "criado", "criado"]);
  });

  it("passa o período e o motivo, e 'ignorar' só quando pedido", async () => {
    const criar = vi.fn(async (casaId: string) => criadoPara(casaId));
    await enviarBloqueios(criar, ["A"], { ...dados, ignorarNoitesBloqueadas: true });
    expect(criar).toHaveBeenCalledWith("A", { ...dados, ignorarNoitesBloqueadas: true });
  });

  it("conflito de uma casa não impede as outras, e traz a mensagem e as noites", async () => {
    const criar = vi.fn(async (casaId: string) => {
      if (casaId === "B") throw conflito409;
      return criadoPara(casaId);
    });
    const resultados = await enviarBloqueios(criar, ["A", "B", "C"], dados);
    expect(resultados.map((r) => r.estado)).toEqual(["criado", "conflito", "criado"]);
    const conflito = resultados[1];
    expect(conflito).toMatchObject({ casaId: "B", mensagem: "Há reservas nesse período. Cancele a reserva antes de bloquear." });
    expect(conflito?.estado === "conflito" && conflito.conflitos).toHaveLength(1);
  });

  it("dado recusado (422) e casa removida (404) também são só daquela casa", async () => {
    const criar = vi.fn(async (casaId: string) => {
      if (casaId === "A") throw new ErroAdmin("VALIDACAO", 422, { erro: "MAXIMO_NOITES", mensagem: "m", detalhes: {} });
      if (casaId === "B") throw new ErroAdmin("NAO_ENCONTRADO", 404);
      return criadoPara(casaId);
    });
    const resultados = await enviarBloqueios(criar, ["A", "B", "C"], dados);
    expect(resultados.map((r) => r.estado)).toEqual(["erro", "erro", "criado"]);
  });

  it.each(["SEM_CONEXAO", "TIMEOUT", "SESSAO_EXPIRADA", "SERVIDOR", "SEM_PERMISSAO", "LIMITE"] as const)(
    "falha %s interrompe: as casas seguintes ficam 'não enviadas' (e não são tentadas)",
    async (tipo) => {
      const criar = vi.fn(async (casaId: string) => {
        if (casaId === "B") throw new ErroAdmin(tipo);
        return criadoPara(casaId);
      });
      const resultados = await enviarBloqueios(criar, ["A", "B", "C", "D"], dados);
      expect(resultados.map((r) => r.estado)).toEqual(["criado", "erro", "nao-enviada", "nao-enviada"]);
      expect(criar).toHaveBeenCalledTimes(2);
    },
  );

  it("um erro que não é da API também interrompe", async () => {
    const criar = vi.fn(async (casaId: string) => {
      if (casaId === "A") throw new TypeError("quebrou");
      return criadoPara(casaId);
    });
    const resultados = await enviarBloqueios(criar, ["A", "B"], dados);
    expect(resultados.map((r) => r.estado)).toEqual(["erro", "nao-enviada"]);
  });

  it("sem casas, nada a enviar", async () => {
    const criar = vi.fn();
    expect(await enviarBloqueios(criar, [], dados)).toEqual([]);
    expect(criar).not.toHaveBeenCalled();
  });
});
