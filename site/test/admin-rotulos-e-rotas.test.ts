import { describe, expect, it } from "vitest";

import { ACAO_DE_STATUS, formatarAtualizacao, pendenciasDaCasa, rotuloDoItemFaltando, rotuloDoStatus } from "../src/lib/admin/rotulos";
import { resolverRotaDoAdmin } from "../src/lib/admin/rotaDoAdmin";

describe("resolverRotaDoAdmin", () => {
  it.each([
    ["/admin", "inicio"],
    ["/admin/", "inicio"],
    ["/admin/casas", "casas"],
    ["/admin/casas/", "casas"],
    ["/admin/bloqueios", "bloqueios"],
    ["/admin/bloqueios/", "bloqueios"],
    ["/admin/callback", "callback"],
  ] as const)("%s → %s", (caminho, nome) => {
    expect(resolverRotaDoAdmin(caminho)).toEqual({ nome });
  });

  it("/admin/casas/nova é a tela de nova casa", () => {
    expect(resolverRotaDoAdmin("/admin/casas/nova")).toEqual({ nome: "casa-nova" });
  });

  it("/admin/casas/<ULID> é a tela da casa, com ou sem barra final", () => {
    const id = "01HQAAAAAAAAAAAAAAAAAAAAAA";
    expect(resolverRotaDoAdmin(`/admin/casas/${id}`)).toEqual({ nome: "casa", casaId: id });
    expect(resolverRotaDoAdmin(`/admin/casas/${id}/`)).toEqual({ nome: "casa", casaId: id });
  });

  it.each(["/admin/casas/abc", "/admin/casas/01HQ", "/admin/casas/../x", "/admin/casas/01HQAAAAAAAAAAAAAAAAAAAAAA/fotos", "/admin/casas/01HQAAAAAAAAAAAAAAAAAAAAAU"])(
    "%s não é uma casa (nem chega à API)",
    (caminho) => {
      expect(resolverRotaDoAdmin(caminho)).toEqual({ nome: "desconhecida" });
    },
  );

  it.each(["/admin/nao-existe", "/admin/casas/abc/fotos/x/y", "/outro", "/admin/callback/extra", "/admin/bloqueios/01HQAAAAAAAAAAAAAAAAAAAAAA"])(
    "%s é desconhecida (a tela explica, não quebra)",
    (caminho) => {
      expect(resolverRotaDoAdmin(caminho)).toEqual({ nome: "desconhecida" });
    },
  );
});

describe("rotuloDoStatus", () => {
  it("traduz os três estados", () => {
    expect(rotuloDoStatus("RASCUNHO")).toBe("Rascunho");
    expect(rotuloDoStatus("ATIVA")).toBe("Ativa");
    expect(rotuloDoStatus("INATIVA")).toBe("Inativa");
  });
});

describe("pendenciasDaCasa (o que falta para ativar, RN7)", () => {
  const base = { status: "RASCUNHO", completa: false, temPrecos: true, totalFotos: 3 } as const;

  it("casa completa não tem pendência", () => {
    expect(pendenciasDaCasa({ ...base, completa: true })).toEqual([]);
  });

  it("aponta fotos e preços que faltam", () => {
    expect(pendenciasDaCasa({ ...base, totalFotos: 0, temPrecos: false })).toEqual(["Sem fotos", "Sem preços válidos"]);
  });

  it("incompleta mesmo com fotos e preços: falta texto", () => {
    expect(pendenciasDaCasa(base)).toEqual(["Falta o resumo ou a descrição"]);
  });

  it("casa já ativa não mostra pendência (não há o que ativar)", () => {
    expect(pendenciasDaCasa({ ...base, status: "ATIVA", totalFotos: 0 })).toEqual([]);
  });
});

describe("formatarAtualizacao", () => {
  it("mostra no fuso de São Paulo, em português", () => {
    expect(formatarAtualizacao("2026-10-11T18:04:00-03:00")).toBe("11/10/2026 às 18:04");
    // Mesmo instante em UTC: continua mostrando o horário de São Paulo.
    expect(formatarAtualizacao("2026-10-11T21:04:00Z")).toBe("11/10/2026 às 18:04");
  });

  it("data inválida não quebra a lista", () => {
    expect(formatarAtualizacao("não é data")).toBe("—");
  });
});

describe("rotuloDoItemFaltando (RN7)", () => {
  it("traduz cada item que o servidor pode listar", () => {
    expect(rotuloDoItemFaltando("fotos")).toBe("adicionar ao menos uma foto");
    expect(rotuloDoItemFaltando("precos")).toBe("configurar preços válidos");
    expect(rotuloDoItemFaltando("textoAlternativo")).toBe("preencher o texto alternativo de todas as fotos");
  });

  it("item desconhecido aparece como veio, em vez de sumir", () => {
    expect(rotuloDoItemFaltando("novoItem")).toBe("novoItem");
  });
});

describe("ACAO_DE_STATUS (um clique)", () => {
  it("rascunho ativa, ativa desativa, inativa reativa", () => {
    expect(ACAO_DE_STATUS.RASCUNHO).toEqual({ destino: "ATIVA", rotulo: "Ativar" });
    expect(ACAO_DE_STATUS.ATIVA).toEqual({ destino: "INATIVA", rotulo: "Desativar" });
    expect(ACAO_DE_STATUS.INATIVA).toEqual({ destino: "ATIVA", rotulo: "Reativar" });
  });

  it("nenhuma ação leva de volta a rascunho (o servidor recusa)", () => {
    for (const acao of Object.values(ACAO_DE_STATUS)) expect(acao.destino).not.toBe("RASCUNHO");
  });
});
