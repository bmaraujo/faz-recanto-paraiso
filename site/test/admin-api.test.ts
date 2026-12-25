/**
 * Cliente da API de admin: o token, a renovação num 401 e a classificação dos erros que a
 * tela precisa explicar (docs/03-tecnico/11-frontend.md, "Tratamento de erro padronizado").
 */
import { describe, expect, it, vi } from "vitest";

import { ClienteAdmin, codigoDoErro, ErroAdmin, mensagemDoErro } from "../src/lib/admin/apiAdmin";
import type { ResultadoToken } from "../src/lib/admin/sessao";

function resposta(status: number, corpo: unknown = {}): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
}

function montar(tokens: ResultadoToken[] = [{ tipo: "ok", token: "tok-1" }]) {
  const buscar = vi.fn<typeof fetch>();
  const obterToken = vi.fn<() => Promise<ResultadoToken>>().mockResolvedValue(tokens[0] ?? { tipo: "sem-sessao" });
  const renovarAgora = vi.fn<() => Promise<ResultadoToken>>().mockResolvedValue(tokens[1] ?? { tipo: "sem-sessao" });
  const cliente = new ClienteAdmin({ obterToken, renovarAgora }, buscar);
  return { cliente, buscar, obterToken, renovarAgora };
}

async function falha(promessa: Promise<unknown>): Promise<ErroAdmin> {
  try {
    await promessa;
  } catch (erro) {
    expect(erro).toBeInstanceOf(ErroAdmin);
    return erro as ErroAdmin;
  }
  throw new Error("Esperava uma falha, mas a chamada deu certo.");
}

describe("listarCasas", () => {
  it("chama GET /api/admin/casas com o token e devolve a lista", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casas: [{ casaId: "01A", nome: "Casa do Lago" }] }));

    const casas = await cliente.listarCasas();

    expect(casas).toEqual([{ casaId: "01A", nome: "Casa do Lago" }]);
    const [url, init] = buscar.mock.calls[0] ?? [];
    expect(url).toBe("/api/admin/casas");
    expect(init?.method).toBe("GET");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer tok-1");
  });

  it("resposta fora do formato vira erro de servidor, não quebra a tela", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { outra: "coisa" }));
    expect((await falha(cliente.listarCasas())).tipo).toBe("SERVIDOR");
  });
});

describe("autenticação", () => {
  it("sem sessão: nem chama a API, pede novo login", async () => {
    const { cliente, buscar } = montar([{ tipo: "sem-sessao" }]);
    expect((await falha(cliente.listarCasas())).tipo).toBe("SESSAO_EXPIRADA");
    expect(buscar).not.toHaveBeenCalled();
  });

  it("sem conexão para renovar o token: avisa que está sem conexão", async () => {
    const { cliente, buscar } = montar([{ tipo: "sem-conexao" }]);
    expect((await falha(cliente.listarCasas())).tipo).toBe("SEM_CONEXAO");
    expect(buscar).not.toHaveBeenCalled();
  });

  it("401: renova o token e repete a chamada UMA vez", async () => {
    const { cliente, buscar, renovarAgora } = montar([{ tipo: "ok", token: "velho" }, { tipo: "ok", token: "novo" }]);
    buscar.mockResolvedValueOnce(resposta(401)).mockResolvedValueOnce(resposta(200, { casas: [] }));

    expect(await cliente.listarCasas()).toEqual([]);

    expect(renovarAgora).toHaveBeenCalledTimes(1);
    expect(buscar).toHaveBeenCalledTimes(2);
    expect((buscar.mock.calls[1]?.[1]?.headers as Record<string, string>).authorization).toBe("Bearer novo");
  });

  it("401 de novo depois de renovar: sessão expirada, sem laço de tentativas", async () => {
    const { cliente, buscar } = montar([{ tipo: "ok", token: "a" }, { tipo: "ok", token: "b" }]);
    buscar.mockResolvedValue(resposta(401));
    expect((await falha(cliente.listarCasas())).tipo).toBe("SESSAO_EXPIRADA");
    expect(buscar).toHaveBeenCalledTimes(2);
  });

  it("401 e a renovação falha: sessão expirada", async () => {
    const { cliente, buscar } = montar([{ tipo: "ok", token: "a" }, { tipo: "sem-sessao" }]);
    buscar.mockResolvedValueOnce(resposta(401));
    expect((await falha(cliente.listarCasas())).tipo).toBe("SESSAO_EXPIRADA");
    expect(buscar).toHaveBeenCalledTimes(1);
  });

  it("401 e sem rede para renovar: sem conexão (a sessão não foi perdida)", async () => {
    const { cliente, buscar } = montar([{ tipo: "ok", token: "a" }, { tipo: "sem-conexao" }]);
    buscar.mockResolvedValueOnce(resposta(401));
    expect((await falha(cliente.listarCasas())).tipo).toBe("SEM_CONEXAO");
  });
});

describe("classificação dos erros", () => {
  it.each([
    [403, "SEM_PERMISSAO"],
    [404, "NAO_ENCONTRADO"],
    [409, "CONFLITO"],
    [400, "VALIDACAO"],
    [422, "VALIDACAO"],
    [429, "LIMITE"],
    [500, "SERVIDOR"],
    [502, "SERVIDOR"],
  ] as const)("HTTP %i vira %s", async (status, tipo) => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(status, { erro: "X", mensagem: "Texto do servidor.", detalhes: {} }));
    const erro = await falha(cliente.listarCasas());
    expect(erro.tipo).toBe(tipo);
    expect(erro.status).toBe(status);
  });

  it("409 e 422 guardam o corpo, para a tela explicar o que mudou", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(
      resposta(409, { erro: "CONFLITO_VERSAO", mensagem: "Esta casa foi alterada em outra aba.", detalhes: {} }),
    );
    const erro = await falha(cliente.listarCasas());
    expect(erro.corpo?.erro).toBe("CONFLITO_VERSAO");
    expect(mensagemDoErro(erro)).toBe("Esta casa foi alterada em outra aba.");
  });

  it("erro de rede e timeout são diferentes", async () => {
    const a = montar();
    a.buscar.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect((await falha(a.cliente.listarCasas())).tipo).toBe("SEM_CONEXAO");

    const b = montar();
    b.buscar.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    expect((await falha(b.cliente.listarCasas())).tipo).toBe("TIMEOUT");
  });

  it("corpo de erro ilegível não derruba a classificação", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 502 }));
    const erro = await falha(cliente.listarCasas());
    expect(erro.tipo).toBe("SERVIDOR");
    expect(erro.corpo).toBeUndefined();
  });
});

describe("mensagemDoErro (acionável: diz o que houve e o que fazer)", () => {
  it.each([
    ["SESSAO_EXPIRADA", /sessão expirou/i],
    ["SEM_PERMISSAO", /não tem permissão/i],
    ["SEM_CONEXAO", /conectar|internet/i],
    ["TIMEOUT", /demorou/i],
    ["LIMITE", /muitas tentativas/i],
    ["SERVIDOR", /servidor/i],
    ["NAO_ENCONTRADO", /não encontr/i],
  ] as const)("%s", (tipo, padrao) => {
    expect(mensagemDoErro(new ErroAdmin(tipo))).toMatch(padrao);
  });

  it("nunca devolve 'erro inesperado' para algo desconhecido", () => {
    expect(mensagemDoErro(new Error("x"))).not.toMatch(/inesperado/i);
    expect(mensagemDoErro(undefined)).toMatch(/tente novamente/i);
  });
});

describe("casa (UC-A02)", () => {
  const ID = "01HQAAAAAAAAAAAAAAAAAAAAAA";
  const entrada = { nome: "Casa do Lago" } as never;

  function ultima(buscar: ReturnType<typeof montar>["buscar"]) {
    const [url, init] = buscar.mock.calls.at(-1) ?? [];
    return { url, metodo: init?.method, corpo: init?.body === undefined ? undefined : JSON.parse(String(init.body)) };
  }

  it("obterCasa: GET na casa", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casaId: ID }));
    expect(await cliente.obterCasa(ID)).toEqual({ casaId: ID });
    expect(ultima(buscar)).toMatchObject({ url: `/api/admin/casas/${ID}`, metodo: "GET" });
  });

  it("criarCasa: POST com o corpo da casa", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(201, { casaId: ID }));
    await cliente.criarCasa(entrada);
    expect(ultima(buscar)).toEqual({ url: "/api/admin/casas", metodo: "POST", corpo: { nome: "Casa do Lago" } });
  });

  it("atualizarCasa: PUT com a versão que o admin leu (E9)", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casaId: ID }));
    await cliente.atualizarCasa(ID, entrada, 7);
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}`, metodo: "PUT", corpo: { nome: "Casa do Lago", versao: 7 } });
  });

  it("alterarStatusDaCasa: POST em /status com o destino", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casaId: ID }));
    await cliente.alterarStatusDaCasa(ID, "ATIVA");
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}/status`, metodo: "POST", corpo: { status: "ATIVA" } });
  });

  it("excluirCasa: DELETE, sem corpo", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { casaId: ID }));
    await cliente.excluirCasa(ID);
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}`, metodo: "DELETE", corpo: undefined });
  });

  it("o identificador vai codificado no caminho (nunca abre outra rota)", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, {}));
    await cliente.obterCasa("../../x?y=1");
    expect(ultima(buscar).url).toBe("/api/admin/casas/..%2F..%2Fx%3Fy%3D1");
  });

  it("codigoDoErro devolve o código de regra do servidor", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(409, { erro: "SLUG_EM_USO", mensagem: "Este endereço já está em uso.", detalhes: {} }));
    const erro = await falha(cliente.criarCasa(entrada));
    expect(erro.tipo).toBe("CONFLITO");
    expect(codigoDoErro(erro)).toBe("SLUG_EM_USO");
    expect(codigoDoErro(new Error("x"))).toBeUndefined();
  });
});

describe("fotos (UC-A03)", () => {
  const ID = "01HQAAAAAAAAAAAAAAAAAAAAAA";
  const ultima = (buscar: ReturnType<typeof montar>["buscar"]) => {
    const [url, init] = buscar.mock.calls.at(-1) ?? [];
    return { url, metodo: init?.method, corpo: init?.body === undefined ? undefined : JSON.parse(String(init.body)) };
  };

  it("solicitarUploadDeFoto: POST em /fotos/upload com o pedido", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { chave: "k", url: "u", campos: {}, expiraEm: "" }));
    await cliente.solicitarUploadDeFoto(ID, { contentType: "image/webp", nomeOriginal: "a.jpg", bytes: 10 });
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}/fotos/upload`, metodo: "POST", corpo: { contentType: "image/webp", nomeOriginal: "a.jpg", bytes: 10 } });
  });

  it("registrarFoto: POST em /fotos", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(201, { fotoId: "F" }));
    await cliente.registrarFoto(ID, { chave: "k", textoAlternativo: "t" });
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}/fotos`, metodo: "POST", corpo: { chave: "k", textoAlternativo: "t" } });
  });

  it("editarFoto, reordenarFotos e excluirFoto devolvem a lista de fotos", async () => {
    const { cliente, buscar } = montar();
    buscar.mockImplementation(async () => resposta(200, { fotos: [{ fotoId: "F" }] }));
    expect(await cliente.editarFoto(ID, "F1", { principal: true })).toEqual([{ fotoId: "F" }]);
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}/fotos/F1`, metodo: "PUT", corpo: { principal: true } });
    await cliente.reordenarFotos(ID, ["B", "A"]);
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}/fotos/ordem`, metodo: "PUT", corpo: { ordem: ["B", "A"] } });
    await cliente.excluirFoto(ID, "F1");
    expect(ultima(buscar)).toMatchObject({ url: `/api/admin/casas/${ID}/fotos/F1`, metodo: "DELETE" });
  });

  it("o id da foto vai codificado (nunca abre outra rota)", async () => {
    const { cliente, buscar } = montar();
    buscar.mockImplementation(async () => resposta(200, { fotos: [] }));
    await cliente.excluirFoto(ID, "../ordem?x=1");
    expect(ultima(buscar).url).toBe(`/api/admin/casas/${ID}/fotos/..%2Fordem%3Fx%3D1`);
    await cliente.editarFoto(ID, "a/b", { legenda: "x" });
    expect(ultima(buscar).url).toBe(`/api/admin/casas/${ID}/fotos/a%2Fb`);
  });

  it("resposta sem a lista de fotos vira erro de servidor", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { outra: 1 }));
    expect((await falha(cliente.excluirFoto(ID, "F1"))).tipo).toBe("SERVIDOR");
  });
});

describe("preços (UC-A04)", () => {
  const ID = "01HQAAAAAAAAAAAAAAAAAAAAAA";
  const CONFIG = {
    diariaBaseCentavos: 50_000, diariaFimDeSemanaCentavos: 65_000, diasFimDeSemana: ["SEX", "SAB"] as ("SEX" | "SAB")[],
    temporadas: [], feriados: [], minNoitesPadrao: 2, maxNoites: 30, taxaLimpezaCentavos: 0,
    hospedesInclusos: 6, capacidadeMaxima: 8, valorHospedeExtraPorNoiteCentavos: 0,
  };
  const ultima = (buscar: ReturnType<typeof montar>["buscar"]) => {
    const [url, init] = buscar.mock.calls.at(-1) ?? [];
    return { url, metodo: init?.method, corpo: init?.body === undefined ? undefined : JSON.parse(String(init.body)) };
  };

  it("obterPrecos: GET em /precos", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { ...CONFIG, versao: 7, valido: true, avisos: [] }));
    expect((await cliente.obterPrecos(ID)).versao).toBe(7);
    expect(ultima(buscar)).toMatchObject({ url: `/api/admin/casas/${ID}/precos`, metodo: "GET" });
  });

  it("salvarPrecos: PUT com a configuração e a versão lida", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { precos: { ...CONFIG, versao: 8 }, avisos: [], reservasFuturasAfetadas: 0, publicacaoPendente: true }));
    await cliente.salvarPrecos(ID, CONFIG, 7);
    expect(ultima(buscar)).toEqual({ url: `/api/admin/casas/${ID}/precos`, metodo: "PUT", corpo: { ...CONFIG, versao: 7 } });
  });

  it("simularPrecos: POST em /precos/validar com a configuração e a estadia", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { valido: true, erros: [], avisos: [], cotacao: null, erroCotacao: null }));
    await cliente.simularPrecos(ID, CONFIG, { checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7 });
    expect(ultima(buscar)).toEqual({
      url: `/api/admin/casas/${ID}/precos/validar`,
      metodo: "POST",
      corpo: { ...CONFIG, simulacao: { checkin: "2026-11-20", checkout: "2026-11-23", hospedes: 7 } },
    });
  });
});

describe("bloqueios (UC-A05)", () => {
  const ID_CASA = "01HQAAAAAAAAAAAAAAAAAAAAAA";
  const ID_BLOQUEIO = "01HRBBBBBBBBBBBBBBBBBBBBBB";
  const ultima = (buscar: ReturnType<typeof vi.fn<typeof fetch>>) => {
    const [url, init] = buscar.mock.calls.at(-1) ?? [];
    return { url, metodo: init?.method, corpo: init?.body === undefined ? undefined : JSON.parse(String(init.body)) };
  };

  it("listarBloqueios: GET sem filtros, devolve a lista", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { bloqueios: [{ bloqueioId: ID_BLOQUEIO }] }));
    expect(await cliente.listarBloqueios()).toEqual([{ bloqueioId: ID_BLOQUEIO }]);
    expect(ultima(buscar)).toMatchObject({ url: "/api/admin/bloqueios", metodo: "GET" });
  });

  it("listarBloqueios: resposta fora do formato vira erro de servidor", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { outra: "coisa" }));
    expect((await falha(cliente.listarBloqueios())).tipo).toBe("SERVIDOR");
  });

  it("criarBloqueio: POST com a casa e o período", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(201, { bloqueioId: ID_BLOQUEIO }));
    await cliente.criarBloqueio(ID_CASA, { inicio: "2026-12-10", fim: "2026-12-15", motivo: "Reforma", ignorarNoitesBloqueadas: true });
    expect(ultima(buscar)).toEqual({
      url: "/api/admin/bloqueios",
      metodo: "POST",
      corpo: { casaId: ID_CASA, inicio: "2026-12-10", fim: "2026-12-15", motivo: "Reforma", ignorarNoitesBloqueadas: true },
    });
  });

  it("criarBloqueio: o 409 chega com os conflitos para a tela nomear", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(
      resposta(409, { erro: "DATAS_INDISPONIVEIS", mensagem: "Há reservas.", detalhes: { conflitos: [{ data: "2026-12-12", tipo: "RESERVA" }] } }),
    );
    const erro = await falha(cliente.criarBloqueio(ID_CASA, { inicio: "2026-12-10", fim: "2026-12-15", motivo: "Reforma" }));
    expect(erro.tipo).toBe("CONFLITO");
    expect(codigoDoErro(erro)).toBe("DATAS_INDISPONIVEIS");
    expect(erro.corpo?.detalhes["conflitos"]).toHaveLength(1);
  });

  it("removerBloqueio: DELETE no bloqueio", async () => {
    const { cliente, buscar } = montar();
    buscar.mockResolvedValueOnce(resposta(200, { bloqueioId: ID_BLOQUEIO, noitesLiberadas: 6 }));
    expect((await cliente.removerBloqueio(ID_BLOQUEIO)).noitesLiberadas).toBe(6);
    expect(ultima(buscar)).toMatchObject({ url: `/api/admin/bloqueios/${ID_BLOQUEIO}`, metodo: "DELETE" });
  });
});
