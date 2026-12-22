import type { APIGatewayProxyEventV2 } from "aws-lambda";
import type { Casa, ConfigPrecos, Foto, PeriodoPreco, StatusCasa } from "@recanto/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Identidade } from "../../../src/lib/auth";
import { ErroHttp } from "../../../src/lib/erros";
import type { PrecosArmazenados } from "../../../src/lib/db";
import type { MetadadosObjeto } from "../../../src/lib/s3";
import { criarEvento } from "../../evento-teste";
import { construirJpeg, construirPng, construirWebp } from "../../fixtures-imagem";

const {
  exigirAdmin,
  criarVerificadorAdmin,
  criarCasa,
  obterCasa,
  atualizarCasa,
  obterConfigPrecos,
  obterPrecosArmazenados,
  salvarPrecos,
  obterConfigGeral,
  apagarHistoricoPrecos,
  erroConflitoVersaoPrecos,
  alterarStatusCasa,
  listarCasas,
  excluirCasa,
  existeOcupacaoFutura,
  registrarFoto,
  substituirFotos,
  criarPresignedPostFoto,
  obterMetadadosObjeto,
  lerInicioObjeto,
  apagarObjeto,
} = vi.hoisted(() => ({
  exigirAdmin: vi.fn<(evento: APIGatewayProxyEventV2, verificador: unknown) => Promise<Identidade>>(),
  criarVerificadorAdmin: vi.fn(() => ({})),
  criarCasa: vi.fn<(casa: Casa) => Promise<void>>(),
  obterCasa: vi.fn<(casaId: string) => Promise<Casa | undefined>>(),
  atualizarCasa: vi.fn<(casa: Casa, versaoAnterior: number, slugAnterior: string) => Promise<void>>(),
  obterConfigPrecos: vi.fn<(casaId: string) => Promise<ConfigPrecos | undefined>>(),
  obterPrecosArmazenados: vi.fn<(casaId: string) => Promise<PrecosArmazenados | undefined>>(),
  salvarPrecos:
    vi.fn<
      (
        casaId: string,
        config: ConfigPrecos,
        anterior: PrecosArmazenados,
        atualizadoPor: string,
        agora: string,
      ) => Promise<number>
    >(),
  obterConfigGeral: vi.fn<() => Promise<{ antecedenciaMinimaDias: number; janelaReservaMeses: number }>>(),
  apagarHistoricoPrecos: vi.fn<(casaId: string) => Promise<void>>(),
  erroConflitoVersaoPrecos: vi.fn<() => Error>(),
  alterarStatusCasa:
    vi.fn<(casaId: string, status: StatusCasa, atualizadoPor: string, agora: string) => Promise<void>>(),
  listarCasas: vi.fn<() => Promise<Casa[]>>(),
  excluirCasa: vi.fn<(casa: Pick<Casa, "casaId" | "slug">) => Promise<void>>(),
  existeOcupacaoFutura: vi.fn<(casaId: string, deInclusive: string) => Promise<boolean>>(),
  registrarFoto:
    vi.fn<
      (
        casaId: string,
        novasFotos: Foto[],
        versaoAnterior: number,
        agora: string,
        atualizadoPor: string,
      ) => Promise<void>
    >(),
  substituirFotos:
    vi.fn<
      (
        casaId: string,
        fotos: Foto[],
        versaoAnterior: number,
        agora: string,
        atualizadoPor: string,
      ) => Promise<void>
    >(),
  criarPresignedPostFoto: vi.fn<(chave: string, contentType: string, agora: Date) => Promise<unknown>>(),
  obterMetadadosObjeto: vi.fn<(chave: string) => Promise<MetadadosObjeto | undefined>>(),
  lerInicioObjeto: vi.fn<(chave: string) => Promise<Buffer>>(),
  apagarObjeto: vi.fn<(chave: string) => Promise<void>>(),
}));

vi.mock("../../../src/lib/auth", () => ({ exigirAdmin, criarVerificadorAdmin }));
vi.mock("../../../src/lib/db", () => ({
  criarCasa,
  listarCasas,
  obterCasa,
  atualizarCasa,
  obterConfigPrecos,
  obterPrecosArmazenados,
  salvarPrecos,
  obterConfigGeral,
  apagarHistoricoPrecos,
  erroConflitoVersaoPrecos,
  alterarStatusCasa,
  excluirCasa,
  existeOcupacaoFutura,
  registrarFoto,
  substituirFotos,
}));
vi.mock("../../../src/lib/s3", () => ({
  criarPresignedPostFoto,
  obterMetadadosObjeto,
  lerInicioObjeto,
  apagarObjeto,
}));

import { handler } from "../../../src/handlers/api-admin";

const ADMIN = { sub: "01HQADMINTESTE" };

const CASA_VALIDA = {
  nome: "Casa do Lago",
  slug: "casa-do-lago",
  resumo: "Casa de madeira à beira do lago, para até 8 pessoas.",
  descricao:
    "## Sobre a casa\n\nUma casa de madeira espaçosa, com varanda de frente para o lago, ideal para famílias.",
  status: "ATIVA", // RN1: ignorado na criação — a casa nasce RASCUNHO de qualquer forma.
  ordem: 10,
  destaque: false,
  capacidadeMaxima: 8,
  hospedesInclusos: 6,
  quartos: 3,
  banheiros: 2,
  camas: [{ tipo: "CASAL", quantidade: 1, ambiente: "Suíte" }],
  comodidades: ["LAGO", "WIFI"],
  localizacao: { enderecoPublico: "Zona rural, Município X - UF" },
};

const CASA_ID = "01HQCASAEXISTENTE00000001";

const CASA_EXISTENTE: Casa = {
  ...CASA_VALIDA,
  status: "ATIVA",
  camas: [],
  comodidades: [],
  casaId: CASA_ID,
  fotos: [],
  tokenIcal: "token-ical-existente",
  publicacaoPendente: false,
  versao: 3,
  criadoEm: "2026-10-01T10:00:00-03:00",
  atualizadoEm: "2026-10-01T10:00:00-03:00",
  atualizadoPor: "01HQOUTROADMIN",
};

function eventoPost(corpo: unknown, cabecalhos: Record<string, string> = {}): APIGatewayProxyEventV2 {
  return criarEvento("POST", "/api/admin/casas", {
    headers: { authorization: "Bearer token-de-teste", ...cabecalhos },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

function eventoPut(casaId: string, corpo: unknown): APIGatewayProxyEventV2 {
  return criarEvento("PUT", `/api/admin/casas/${casaId}`, {
    headers: { authorization: "Bearer token-de-teste" },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

function eventoStatus(casaId: string, corpo: unknown): APIGatewayProxyEventV2 {
  return criarEvento("POST", `/api/admin/casas/${casaId}/status`, {
    headers: { authorization: "Bearer token-de-teste" },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

const PRECOS_VALIDOS: ConfigPrecos = {
  diariaBaseCentavos: 50_000,
  diariaFimDeSemanaCentavos: 65_000,
  diasFimDeSemana: ["SEX", "SAB"],
  temporadas: [],
  feriados: [],
  minNoitesPadrao: 2,
  maxNoites: 60,
  taxaLimpezaCentavos: 25_000,
  hospedesInclusos: 6,
  capacidadeMaxima: 8,
  valorHospedeExtraPorNoiteCentavos: 5_000,
};

const PRECOS_ARMAZENADOS: PrecosArmazenados = {
  config: PRECOS_VALIDOS,
  versao: 7,
  atualizadoEm: "2026-10-11T18:04:00-03:00",
  atualizadoPor: "01HQOUTROADMIN",
};

const CASA_COMPLETA_PARA_ATIVAR: Casa = {
  ...CASA_EXISTENTE,
  fotos: [
    {
      fotoId: "01HQ9999999999999999999999",
      chave: "midia/casas/01HQ.../fachada.webp",
      largura: 1600,
      altura: 1067,
      bytes: 184_320,
      legenda: "Fachada",
      textoAlternativo: "Casa de madeira vista do lago",
      ordem: 10,
      principal: true,
      enviadaEm: "2026-10-11T18:04:00-03:00",
    },
  ],
};

function eventoGet(caminho: string): APIGatewayProxyEventV2 {
  return criarEvento("GET", caminho, { headers: { authorization: "Bearer token-de-teste" } });
}

function eventoDelete(casaId: string): APIGatewayProxyEventV2 {
  return criarEvento("DELETE", `/api/admin/casas/${casaId}`, {
    headers: { authorization: "Bearer token-de-teste" },
  });
}

function eventoUploadFoto(casaId: string, corpo: unknown): APIGatewayProxyEventV2 {
  return criarEvento("POST", `/api/admin/casas/${casaId}/fotos/upload`, {
    headers: { authorization: "Bearer token-de-teste" },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

function eventoRegistrarFoto(casaId: string, corpo: unknown): APIGatewayProxyEventV2 {
  return criarEvento("POST", `/api/admin/casas/${casaId}/fotos`, {
    headers: { authorization: "Bearer token-de-teste" },
    body: typeof corpo === "string" ? corpo : JSON.stringify(corpo),
  });
}

const UPLOAD_VALIDO = { contentType: "image/webp", nomeOriginal: "fachada.jpg", bytes: 184_320 };

const CHAVE_VALIDA = `midia/casas/${CASA_ID}/01HRFOTO0000000000000001-a3f9c1.webp`;

const REGISTRO_VALIDO = {
  chave: CHAVE_VALIDA,
  textoAlternativo: "Casa de madeira com varanda, vista do lago ao fundo",
  legenda: "Fachada vista do lago",
};

const PRESIGNED_RESULTADO = {
  chave: "midia/casas/01HQCASAEXISTENTE00000001/01HRFOTO-a3f9c1.webp",
  url: "https://bucket-de-teste.s3.amazonaws.com/",
  campos: { key: "midia/casas/.../x.webp", "Content-Type": "image/webp" },
  expiraEm: "2026-10-11T18:09:00-03:00",
};

const METADADOS_WEBP_VALIDOS: MetadadosObjeto = { bytes: 184_320, contentType: "image/webp" };

beforeEach(() => {
  exigirAdmin.mockReset();
  criarCasa.mockReset();
  obterCasa.mockReset();
  atualizarCasa.mockReset();
  obterConfigPrecos.mockReset();
  obterPrecosArmazenados.mockReset();
  salvarPrecos.mockReset();
  obterConfigGeral.mockReset();
  apagarHistoricoPrecos.mockReset();
  erroConflitoVersaoPrecos.mockReset();
  alterarStatusCasa.mockReset();
  listarCasas.mockReset();
  excluirCasa.mockReset();
  existeOcupacaoFutura.mockReset();
  registrarFoto.mockReset();
  substituirFotos.mockReset();
  criarPresignedPostFoto.mockReset();
  obterMetadadosObjeto.mockReset();
  lerInicioObjeto.mockReset();
  apagarObjeto.mockReset();
  exigirAdmin.mockResolvedValue(ADMIN);
  criarCasa.mockResolvedValue(undefined);
  obterCasa.mockResolvedValue(CASA_EXISTENTE);
  atualizarCasa.mockResolvedValue(undefined);
  obterConfigPrecos.mockResolvedValue(PRECOS_VALIDOS);
  obterPrecosArmazenados.mockResolvedValue(PRECOS_ARMAZENADOS);
  salvarPrecos.mockResolvedValue(PRECOS_ARMAZENADOS.versao + 1);
  obterConfigGeral.mockResolvedValue({ antecedenciaMinimaDias: 0, janelaReservaMeses: 36 });
  apagarHistoricoPrecos.mockResolvedValue(undefined);
  erroConflitoVersaoPrecos.mockImplementation(
    () => new ErroHttp(409, "CONFLITO_VERSAO", "Os preços foram alterados em outra aba."),
  );
  alterarStatusCasa.mockResolvedValue(undefined);
  listarCasas.mockResolvedValue([]);
  excluirCasa.mockResolvedValue(undefined);
  existeOcupacaoFutura.mockResolvedValue(false);
  registrarFoto.mockResolvedValue(undefined);
  substituirFotos.mockResolvedValue(undefined);
  criarPresignedPostFoto.mockResolvedValue(PRESIGNED_RESULTADO);
  obterMetadadosObjeto.mockResolvedValue(METADADOS_WEBP_VALIDOS);
  lerInicioObjeto.mockResolvedValue(construirWebp(1600, 1067));
  apagarObjeto.mockResolvedValue(undefined);
});

describe("autenticação (RN8)", () => {
  it("responde 401 quando exigirAdmin rejeita por falta de token", async () => {
    exigirAdmin.mockRejectedValue(new ErroHttp(401, "NAO_AUTENTICADO", "Autenticação necessária."));

    const resposta = await handler(eventoPost(CASA_VALIDA));

    expect(resposta.statusCode).toBe(401);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "NAO_AUTENTICADO" });
    expect(criarCasa).not.toHaveBeenCalled();
  });

  it("responde 403 quando o token é válido mas sem o grupo admin", async () => {
    exigirAdmin.mockRejectedValue(
      new ErroHttp(403, "NAO_AUTORIZADO", "Sua conta não tem permissão para acessar o backoffice."),
    );

    const resposta = await handler(eventoPost(CASA_VALIDA));

    expect(resposta.statusCode).toBe(403);
    expect(criarCasa).not.toHaveBeenCalled();
  });

  it("verifica a autenticação antes de rotear — rota inexistente ainda exige admin", async () => {
    exigirAdmin.mockRejectedValue(new ErroHttp(401, "NAO_AUTENTICADO", "Autenticação necessária."));

    const resposta = await handler(criarEvento("GET", "/api/admin/rota-que-nao-existe"));

    expect(resposta.statusCode).toBe(401);
  });
});

describe("rota não encontrada", () => {
  it("responde 404 quando autenticado mas a rota não existe", async () => {
    const resposta = await handler(criarEvento("GET", "/api/admin/rota-que-nao-existe", {
      headers: { authorization: "Bearer token-de-teste" },
    }));

    expect(resposta.statusCode).toBe(404);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "NAO_ENCONTRADO" });
  });
});

describe("POST /api/admin/casas (UC-A02)", () => {
  it("cria a casa e responde 201 com o item completo", async () => {
    const resposta = await handler(eventoPost(CASA_VALIDA));

    expect(resposta.statusCode).toBe(201);
    expect(criarCasa).toHaveBeenCalledOnce();

    const casaCriada = criarCasa.mock.calls[0]?.[0] as Casa;
    expect(casaCriada).toMatchObject({
      nome: CASA_VALIDA.nome,
      slug: CASA_VALIDA.slug,
      status: "RASCUNHO",
      fotos: [],
      publicacaoPendente: false,
      versao: 0,
      atualizadoPor: ADMIN.sub,
    });
    expect(casaCriada.casaId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(casaCriada.tokenIcal.length).toBeGreaterThan(0);
    expect(casaCriada.criadoEm).toBe(casaCriada.atualizadoEm);

    expect(JSON.parse(resposta.body as string)).toEqual(casaCriada);
  });

  it("RN1: ignora o status enviado no corpo — a casa sempre nasce RASCUNHO", async () => {
    await handler(eventoPost({ ...CASA_VALIDA, status: "INATIVA" }));

    const casaCriada = criarCasa.mock.calls[0]?.[0] as Casa;
    expect(casaCriada.status).toBe("RASCUNHO");
  });

  it("responde 400 quando o corpo está ausente", async () => {
    const resposta = await handler(criarEvento("POST", "/api/admin/casas", {
      headers: { authorization: "Bearer token-de-teste" },
    }));

    expect(resposta.statusCode).toBe(400);
    expect(criarCasa).not.toHaveBeenCalled();
  });

  it("responde 400 quando o corpo não é JSON válido", async () => {
    const resposta = await handler(eventoPost("{ isto não é json"));
    expect(resposta.statusCode).toBe(400);
  });

  it("responde 400 com os campos inválidos quando a entrada falha o schema", async () => {
    const resposta = await handler(eventoPost({ ...CASA_VALIDA, hospedesInclusos: 99 }));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      erro: "ENTRADA_INVALIDA",
      detalhes: { campos: ["hospedesInclusos"] },
    });
    expect(criarCasa).not.toHaveBeenCalled();
  });

  it("responde 413 quando o corpo excede o limite de tamanho", async () => {
    const corpoGigante = { ...CASA_VALIDA, descricao: "a".repeat(80_000) };
    const resposta = await handler(eventoPost(corpoGigante));

    expect(resposta.statusCode).toBe(413);
    expect(criarCasa).not.toHaveBeenCalled();
  });

  it("responde 409 SLUG_EM_USO quando criarCasa rejeita por slug duplicado (E1)", async () => {
    criarCasa.mockRejectedValue(
      new ErroHttp(409, "SLUG_EM_USO", "Este endereço já está em uso por outra casa."),
    );

    const resposta = await handler(eventoPost(CASA_VALIDA));

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "SLUG_EM_USO" });
  });
});

describe("PUT /api/admin/casas/{casaId} (UC-A02, E9)", () => {
  const EDICAO_VALIDA = { ...CASA_VALIDA, versao: CASA_EXISTENTE.versao };

  it("atualiza a casa e responde 200 com o item completo", async () => {
    const resposta = await handler(eventoPut(CASA_ID, EDICAO_VALIDA));

    expect(resposta.statusCode).toBe(200);
    expect(obterCasa).toHaveBeenCalledWith(CASA_ID);
    expect(atualizarCasa).toHaveBeenCalledOnce();

    const [casaAtualizada, versaoAnterior, slugAnterior] = atualizarCasa.mock.calls[0] as [
      Casa,
      number,
      string,
    ];
    expect(casaAtualizada).toMatchObject({
      casaId: CASA_ID,
      nome: CASA_VALIDA.nome,
      status: CASA_EXISTENTE.status,
      publicacaoPendente: true,
      versao: CASA_EXISTENTE.versao + 1,
      atualizadoPor: ADMIN.sub,
      tokenIcal: CASA_EXISTENTE.tokenIcal,
    });
    expect(versaoAnterior).toBe(CASA_EXISTENTE.versao);
    expect(slugAnterior).toBe(CASA_EXISTENTE.slug);
    expect(JSON.parse(resposta.body as string)).toEqual(casaAtualizada);
  });

  it("ignora o status enviado — só POST .../status muda o status (RN7 fica intacto)", async () => {
    await handler(eventoPut(CASA_ID, { ...EDICAO_VALIDA, status: "RASCUNHO" }));

    const casaAtualizada = atualizarCasa.mock.calls[0]?.[0] as Casa;
    expect(casaAtualizada.status).toBe(CASA_EXISTENTE.status);
  });

  it("responde 404 quando a casa não existe", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoPut(CASA_ID, EDICAO_VALIDA));

    expect(resposta.statusCode).toBe(404);
    expect(atualizarCasa).not.toHaveBeenCalled();
  });

  it("responde 400 quando falta a versao no corpo", async () => {
    const { versao: _v, ...semVersao } = EDICAO_VALIDA;
    const resposta = await handler(eventoPut(CASA_ID, semVersao));

    expect(resposta.statusCode).toBe(400);
    expect(obterCasa).not.toHaveBeenCalled();
  });

  it("responde 413 quando o corpo excede o limite de tamanho", async () => {
    const resposta = await handler(
      eventoPut(CASA_ID, { ...EDICAO_VALIDA, descricao: "a".repeat(80_000) }),
    );
    expect(resposta.statusCode).toBe(413);
  });

  it("RN4/E6: 422 SLUG_IMUTAVEL ao tentar mudar o slug de casa não-RASCUNHO", async () => {
    const resposta = await handler(
      eventoPut(CASA_ID, { ...EDICAO_VALIDA, slug: "novo-slug" }),
    );

    expect(resposta.statusCode).toBe(422);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "SLUG_IMUTAVEL" });
    expect(atualizarCasa).not.toHaveBeenCalled();
  });

  it("permite mudar o slug quando a casa ainda está em RASCUNHO", async () => {
    obterCasa.mockResolvedValue({ ...CASA_EXISTENTE, status: "RASCUNHO" });

    const resposta = await handler(eventoPut(CASA_ID, { ...EDICAO_VALIDA, slug: "novo-slug" }));

    expect(resposta.statusCode).toBe(200);
    expect(atualizarCasa).toHaveBeenCalledOnce();
  });

  it("responde 409 CONFLITO_VERSAO quando atualizarCasa rejeita (E9)", async () => {
    atualizarCasa.mockRejectedValue(
      new ErroHttp(409, "CONFLITO_VERSAO", "Esta casa foi alterada em outra aba."),
    );

    const resposta = await handler(eventoPut(CASA_ID, EDICAO_VALIDA));

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "CONFLITO_VERSAO" });
  });

  it("responde 409 SLUG_EM_USO quando atualizarCasa rejeita por slug em uso", async () => {
    obterCasa.mockResolvedValue({ ...CASA_EXISTENTE, status: "RASCUNHO" });
    atualizarCasa.mockRejectedValue(
      new ErroHttp(409, "SLUG_EM_USO", "Este endereço já está em uso por outra casa."),
    );

    const resposta = await handler(eventoPut(CASA_ID, { ...EDICAO_VALIDA, slug: "slug-de-outra-casa" }));

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "SLUG_EM_USO" });
  });
});

describe("POST /api/admin/casas/{casaId}/status (UC-A02, RN7)", () => {
  it("9. ativa uma casa completa e responde 200", async () => {
    obterCasa.mockResolvedValue(CASA_COMPLETA_PARA_ATIVAR);

    const resposta = await handler(eventoStatus(CASA_ID, { status: "ATIVA" }));

    expect(resposta.statusCode).toBe(200);
    expect(alterarStatusCasa).toHaveBeenCalledWith(CASA_ID, "ATIVA", ADMIN.sub, expect.any(String));
    const corpo = JSON.parse(resposta.body as string) as Casa;
    expect(corpo).toMatchObject({
      status: "ATIVA",
      versao: CASA_COMPLETA_PARA_ATIVAR.versao + 1,
      publicacaoPendente: true,
      atualizadoPor: ADMIN.sub,
    });
  });

  it("6. ativar casa sem fotos falha com 422 e faltando: ['fotos']", async () => {
    const resposta = await handler(eventoStatus(CASA_ID, { status: "ATIVA" })); // CASA_EXISTENTE não tem fotos

    expect(resposta.statusCode).toBe(422);
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      erro: "CASA_INCOMPLETA",
      detalhes: { faltando: ["fotos"] },
    });
    expect(alterarStatusCasa).not.toHaveBeenCalled();
  });

  it("7. ativar casa sem preços válidos falha com 422", async () => {
    obterCasa.mockResolvedValue(CASA_COMPLETA_PARA_ATIVAR);
    obterConfigPrecos.mockResolvedValue(undefined);

    const resposta = await handler(eventoStatus(CASA_ID, { status: "ATIVA" }));

    expect(resposta.statusCode).toBe(422);
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      erro: "CASA_INCOMPLETA",
      detalhes: { faltando: ["precos"] },
    });
  });

  it("A1: desativa (INATIVA) sem exigir completude", async () => {
    const resposta = await handler(eventoStatus(CASA_ID, { status: "INATIVA" }));

    expect(resposta.statusCode).toBe(200);
    expect(alterarStatusCasa).toHaveBeenCalledWith(CASA_ID, "INATIVA", ADMIN.sub, expect.any(String));
    expect(obterConfigPrecos).not.toHaveBeenCalled();
  });

  it("RN4 (decisão 20): RASCUNHO nunca é destino válido por aqui", async () => {
    const resposta = await handler(eventoStatus(CASA_ID, { status: "RASCUNHO" }));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "ENTRADA_INVALIDA" });
    expect(obterCasa).not.toHaveBeenCalled();
    expect(alterarStatusCasa).not.toHaveBeenCalled();
  });

  it("responde 404 quando a casa não existe", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoStatus(CASA_ID, { status: "ATIVA" }));

    expect(resposta.statusCode).toBe(404);
    expect(alterarStatusCasa).not.toHaveBeenCalled();
  });

  it("responde 400 quando o status não é um valor do enum", async () => {
    const resposta = await handler(eventoStatus(CASA_ID, { status: "PUBLICADA" }));
    expect(resposta.statusCode).toBe(400);
  });

  it("responde 400 quando o corpo está ausente", async () => {
    const resposta = await handler(
      criarEvento("POST", `/api/admin/casas/${CASA_ID}/status`, {
        headers: { authorization: "Bearer token-de-teste" },
      }),
    );
    expect(resposta.statusCode).toBe(400);
  });
});

describe("GET /api/admin/casas (UC-A02, lista)", () => {
  it("lista vazia quando não há casas cadastradas", async () => {
    const resposta = await handler(eventoGet("/api/admin/casas"));

    expect(resposta.statusCode).toBe(200);
    expect(JSON.parse(resposta.body as string)).toEqual({ casas: [] });
  });

  it("projeta os campos da lista para uma casa completa (fotos e preços válidos)", async () => {
    listarCasas.mockResolvedValue([CASA_COMPLETA_PARA_ATIVAR]);
    obterConfigPrecos.mockResolvedValue(PRECOS_VALIDOS);

    const resposta = await handler(eventoGet("/api/admin/casas"));
    const { casas } = JSON.parse(resposta.body as string) as { casas: Record<string, unknown>[] };

    expect(casas).toHaveLength(1);
    expect(casas[0]).toMatchObject({
      casaId: CASA_COMPLETA_PARA_ATIVAR.casaId,
      slug: CASA_COMPLETA_PARA_ATIVAR.slug,
      totalFotos: 1,
      temPrecos: true,
      completa: true,
      fotoPrincipalUrl: `/${CASA_COMPLETA_PARA_ATIVAR.fotos[0]?.chave}`,
      reservasAtivas: 0,
    });
  });

  it("completa e temPrecos ficam false quando faltam fotos e preços válidos", async () => {
    listarCasas.mockResolvedValue([CASA_EXISTENTE]); // CASA_EXISTENTE não tem fotos
    obterConfigPrecos.mockResolvedValue(undefined);

    const resposta = await handler(eventoGet("/api/admin/casas"));
    const { casas } = JSON.parse(resposta.body as string) as { casas: Record<string, unknown>[] };

    expect(casas[0]).toMatchObject({ completa: false, temPrecos: false });
    expect(casas[0]?.fotoPrincipalUrl).toBeUndefined();
  });
});

describe("GET /api/admin/casas/{casaId} (UC-A02, detalhe)", () => {
  it("responde 200 com a casa completa", async () => {
    const resposta = await handler(eventoGet(`/api/admin/casas/${CASA_ID}`));

    expect(resposta.statusCode).toBe(200);
    expect(obterCasa).toHaveBeenCalledWith(CASA_ID);
    expect(JSON.parse(resposta.body as string)).toEqual(CASA_EXISTENTE);
  });

  it("responde 404 quando a casa não existe", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoGet(`/api/admin/casas/${CASA_ID}`));

    expect(resposta.statusCode).toBe(404);
  });
});

describe("DELETE /api/admin/casas/{casaId} (UC-A02, RN14)", () => {
  it("16. exclui casa sem ocupação futura e responde 200", async () => {
    const resposta = await handler(eventoDelete(CASA_ID));

    expect(resposta.statusCode).toBe(200);
    expect(existeOcupacaoFutura).toHaveBeenCalledWith(CASA_ID, expect.any(String));
    expect(excluirCasa).toHaveBeenCalledWith(CASA_EXISTENTE);
    expect(apagarHistoricoPrecos).toHaveBeenCalledWith(CASA_ID);
    expect(JSON.parse(resposta.body as string)).toEqual({ casaId: CASA_ID });
  });

  it("apaga do S3 as fotos da casa excluída (sem isso ficariam órfãs para sempre)", async () => {
    obterCasa.mockResolvedValue({
      ...CASA_EXISTENTE,
      fotos: [foto(1, 10, true), foto(2, 20)],
    });

    const resposta = await handler(eventoDelete(CASA_ID));

    expect(resposta.statusCode).toBe(200);
    expect(apagarObjeto).toHaveBeenCalledTimes(2);
    expect(apagarObjeto).toHaveBeenCalledWith(foto(1, 10).chave);
    expect(apagarObjeto).toHaveBeenCalledWith(foto(2, 20).chave);
  });

  it("falha do S3 ao apagar as fotos não desfaz a exclusão da casa (best-effort)", async () => {
    obterCasa.mockResolvedValue({ ...CASA_EXISTENTE, fotos: [foto(1, 10, true)] });
    apagarObjeto.mockRejectedValue(new Error("S3 fora do ar"));

    const resposta = await handler(eventoDelete(CASA_ID));

    expect(resposta.statusCode).toBe(200);
    expect(excluirCasa).toHaveBeenCalled();
  });

  it("não toca no S3 quando a exclusão da casa é recusada (RN14)", async () => {
    obterCasa.mockResolvedValue({ ...CASA_EXISTENTE, fotos: [foto(1, 10, true)] });
    existeOcupacaoFutura.mockResolvedValue(true);

    await handler(eventoDelete(CASA_ID));

    expect(apagarObjeto).not.toHaveBeenCalled();
  });

  it("15. exclui casa com reserva confirmada → 409 CASA_COM_RESERVAS, sem apagar", async () => {
    existeOcupacaoFutura.mockResolvedValue(true);

    const resposta = await handler(eventoDelete(CASA_ID));

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "CASA_COM_RESERVAS" });
    expect(excluirCasa).not.toHaveBeenCalled();
  });

  it("responde 404 quando a casa não existe", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoDelete(CASA_ID));

    expect(resposta.statusCode).toBe(404);
    expect(existeOcupacaoFutura).not.toHaveBeenCalled();
    expect(excluirCasa).not.toHaveBeenCalled();
    expect(apagarHistoricoPrecos).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/casas/{casaId}/fotos/upload (UC-A03)", () => {
  it("responde 200 com o presigned POST", async () => {
    const resposta = await handler(eventoUploadFoto(CASA_ID, UPLOAD_VALIDO));

    expect(resposta.statusCode).toBe(200);
    expect(obterCasa).toHaveBeenCalledWith(CASA_ID);
    expect(JSON.parse(resposta.body as string)).toEqual(PRESIGNED_RESULTADO);
  });

  it("chama criarPresignedPostFoto com uma chave sob midia/casas/<casaId>/ e o Content-Type pedido", async () => {
    await handler(eventoUploadFoto(CASA_ID, UPLOAD_VALIDO));

    expect(criarPresignedPostFoto).toHaveBeenCalledOnce();
    const [chave, contentType] = criarPresignedPostFoto.mock.calls[0] as [string, string, Date];
    expect(chave).toMatch(new RegExp(`^midia/casas/${CASA_ID}/[0-9A-HJKMNP-TV-Z]{26}-[0-9a-f]{6}\\.webp$`));
    expect(contentType).toBe("image/webp");
  });

  it("responde 404 quando a casa não existe", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoUploadFoto(CASA_ID, UPLOAD_VALIDO));

    expect(resposta.statusCode).toBe(404);
    expect(criarPresignedPostFoto).not.toHaveBeenCalled();
  });

  it("RN1: responde 422 LIMITE_FOTOS na 41ª foto", async () => {
    const fotoBase = CASA_COMPLETA_PARA_ATIVAR.fotos[0] as (typeof CASA_COMPLETA_PARA_ATIVAR.fotos)[number];
    const fotosNoLimite = Array.from({ length: 40 }, (_v, indice) => ({
      ...fotoBase,
      fotoId: `01HQ${String(indice).padStart(22, "0")}`,
      ordem: indice,
    }));
    obterCasa.mockResolvedValue({ ...CASA_EXISTENTE, fotos: fotosNoLimite });

    const resposta = await handler(eventoUploadFoto(CASA_ID, UPLOAD_VALIDO));

    expect(resposta.statusCode).toBe(422);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "LIMITE_FOTOS" });
    expect(criarPresignedPostFoto).not.toHaveBeenCalled();
  });

  it("RN2: responde 422 TIPO_NAO_SUPORTADO quando o contentType não está na allowlist (ex.: SVG)", async () => {
    const resposta = await handler(
      eventoUploadFoto(CASA_ID, { ...UPLOAD_VALIDO, contentType: "image/svg+xml" }),
    );

    expect(resposta.statusCode).toBe(422);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "TIPO_NAO_SUPORTADO" });
    expect(obterCasa).not.toHaveBeenCalled();
  });

  it("responde 400 quando o corpo está ausente", async () => {
    const resposta = await handler(
      criarEvento("POST", `/api/admin/casas/${CASA_ID}/fotos/upload`, {
        headers: { authorization: "Bearer token-de-teste" },
      }),
    );

    expect(resposta.statusCode).toBe(400);
  });
});

describe("POST /api/admin/casas/{casaId}/fotos (UC-A03, registro)", () => {
  it("registra a foto e responde 201 com largura/altura extraídas de verdade (RN14)", async () => {
    obterMetadadosObjeto.mockResolvedValue({ bytes: 200_000, contentType: "image/webp" });
    lerInicioObjeto.mockResolvedValue(construirWebp(800, 600));

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(201);
    const foto = JSON.parse(resposta.body as string) as Foto;
    expect(foto).toMatchObject({
      chave: CHAVE_VALIDA,
      largura: 800,
      altura: 600,
      bytes: 200_000,
      legenda: REGISTRO_VALIDO.legenda,
      textoAlternativo: REGISTRO_VALIDO.textoAlternativo,
      principal: false,
      ordem: 10,
    });
    expect(registrarFoto).toHaveBeenCalledWith(
      CASA_ID,
      [foto],
      CASA_EXISTENTE.versao,
      expect.any(String),
      ADMIN.sub,
    );
  });

  it("também registra JPEG e PNG, não só WebP (a validação não é hardcoded para um formato)", async () => {
    obterMetadadosObjeto.mockResolvedValue({ bytes: 150_000, contentType: "image/jpeg" });
    lerInicioObjeto.mockResolvedValue(construirJpeg(4000, 3000));

    const respostaJpeg = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));
    expect(respostaJpeg.statusCode).toBe(201);
    expect(JSON.parse(respostaJpeg.body as string)).toMatchObject({ largura: 4000, altura: 3000 });

    obterMetadadosObjeto.mockResolvedValue({ bytes: 90_000, contentType: "image/png" });
    lerInicioObjeto.mockResolvedValue(construirPng(640, 480));

    const respostaPng = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));
    expect(respostaPng.statusCode).toBe(201);
    expect(JSON.parse(respostaPng.body as string)).toMatchObject({ largura: 640, altura: 480 });
  });

  const FOTO_EXISTENTE = CASA_COMPLETA_PARA_ATIVAR.fotos[0] as Foto;

  it("primeira foto da casa recebe ordem 10; a próxima soma 10 à maior ordem existente", async () => {
    obterCasa.mockResolvedValue({
      ...CASA_EXISTENTE,
      fotos: [{ ...FOTO_EXISTENTE, ordem: 30 }],
    });

    await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    const [, novasFotos] = registrarFoto.mock.calls[0] as [string, Foto[], number, string, string];
    expect(novasFotos[novasFotos.length - 1]?.ordem).toBe(40);
  });

  it("RN7: marcar a nova foto como principal desmarca as demais na mesma escrita", async () => {
    obterCasa.mockResolvedValue({
      ...CASA_EXISTENTE,
      fotos: [{ ...FOTO_EXISTENTE, principal: true }],
    });

    await handler(eventoRegistrarFoto(CASA_ID, { ...REGISTRO_VALIDO, principal: true }));

    const [, novasFotos] = registrarFoto.mock.calls[0] as [string, Foto[], number, string, string];
    expect(novasFotos[0]?.principal).toBe(false); // a que já existia
    expect(novasFotos[1]?.principal).toBe(true); // a nova
  });

  it("responde 404 quando a casa não existe", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(404);
    expect(obterMetadadosObjeto).not.toHaveBeenCalled();
  });

  it("RN1: responde 422 LIMITE_FOTOS antes de qualquer chamada ao S3 (UX)", async () => {
    const fotoBase = CASA_COMPLETA_PARA_ATIVAR.fotos[0] as (typeof CASA_COMPLETA_PARA_ATIVAR.fotos)[number];
    const fotosNoLimite = Array.from({ length: 40 }, (_v, indice) => ({
      ...fotoBase,
      fotoId: `01HQ${String(indice).padStart(22, "0")}`,
    }));
    obterCasa.mockResolvedValue({ ...CASA_EXISTENTE, fotos: fotosNoLimite });

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(422);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "LIMITE_FOTOS" });
    expect(obterMetadadosObjeto).not.toHaveBeenCalled();
  });

  it("RN11: responde 400 quando a chave não pertence ao prefixo desta casa", async () => {
    const resposta = await handler(
      eventoRegistrarFoto(CASA_ID, { ...REGISTRO_VALIDO, chave: "midia/casas/OUTRA-CASA/x.webp" }),
    );

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "ENTRADA_INVALIDA" });
    expect(obterMetadadosObjeto).not.toHaveBeenCalled();
  });

  it("5. responde 400 quando a chave não corresponde a nenhum arquivo enviado", async () => {
    obterMetadadosObjeto.mockResolvedValue(undefined);

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "ENTRADA_INVALIDA" });
    expect(lerInicioObjeto).not.toHaveBeenCalled();
  });

  it("responde 400 quando o objeto excede o teto de tamanho (RN3, defensivo)", async () => {
    obterMetadadosObjeto.mockResolvedValue({ bytes: 10_000_000, contentType: "image/webp" });

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(400);
    expect(lerInicioObjeto).not.toHaveBeenCalled();
  });

  it("RN2: responde 422 TIPO_NAO_SUPORTADO quando o Content-Type armazenado não está na allowlist", async () => {
    obterMetadadosObjeto.mockResolvedValue({ bytes: 100_000, contentType: "image/svg+xml" });

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(422);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "TIPO_NAO_SUPORTADO" });
    expect(lerInicioObjeto).not.toHaveBeenCalled();
  });

  it("6/E5: HTML com Content-Type: image/webp (magic number não casa) → 400 ARQUIVO_INVALIDO e apaga o objeto", async () => {
    lerInicioObjeto.mockResolvedValue(Buffer.from("<!DOCTYPE html>", "utf8"));

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "ARQUIVO_INVALIDO" });
    expect(apagarObjeto).toHaveBeenCalledWith(CHAVE_VALIDA);
    expect(registrarFoto).not.toHaveBeenCalled();
  });

  it("400 ARQUIVO_INVALIDO quando a magic number bate mas as dimensões não podem ser extraídas", async () => {
    // Primeiros 3 bytes de JPEG válido, mas truncado antes do SOF.
    lerInicioObjeto.mockResolvedValue(Buffer.from([0xff, 0xd8, 0xff]));
    obterMetadadosObjeto.mockResolvedValue({ bytes: 100_000, contentType: "image/jpeg" });

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "ARQUIVO_INVALIDO" });
    expect(apagarObjeto).toHaveBeenCalledWith(CHAVE_VALIDA);
  });

  it("não falha a resposta quando apagarObjeto rejeita (best-effort, E5/E10)", async () => {
    lerInicioObjeto.mockResolvedValue(Buffer.from("não é imagem", "utf8"));
    apagarObjeto.mockRejectedValue(new Error("S3 indisponível"));

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "ARQUIVO_INVALIDO" });
  });

  it("RN5: responde 400 quando falta textoAlternativo", async () => {
    const { textoAlternativo: _t, ...semTexto } = REGISTRO_VALIDO;
    const resposta = await handler(eventoRegistrarFoto(CASA_ID, semTexto));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "ENTRADA_INVALIDA" });
    expect(obterCasa).not.toHaveBeenCalled();
  });

  it("responde 400 quando o corpo está ausente", async () => {
    const resposta = await handler(
      criarEvento("POST", `/api/admin/casas/${CASA_ID}/fotos`, {
        headers: { authorization: "Bearer token-de-teste" },
      }),
    );

    expect(resposta.statusCode).toBe(400);
  });

  it("responde 409 CONFLITO_VERSAO quando registrarFoto rejeita por concorrência", async () => {
    registrarFoto.mockRejectedValue(
      new ErroHttp(409, "CONFLITO_VERSAO", "Esta casa foi alterada em outra aba."),
    );

    const resposta = await handler(eventoRegistrarFoto(CASA_ID, REGISTRO_VALIDO));

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "CONFLITO_VERSAO" });
  });
});

// ---------------------------------------------------------------------------
// UC-A04 — preços. `validarConfigPrecos`/`calcularCotacao` NÃO são mockados: o
// que importa aqui é o handler aplicar as regras reais, não só chamar a função.
// ---------------------------------------------------------------------------

function eventoPrecos(
  metodo: "GET" | "PUT" | "POST",
  casaId: string,
  corpo?: unknown,
  sufixo = "",
): APIGatewayProxyEventV2 {
  return criarEvento(metodo, `/api/admin/casas/${casaId}/precos${sufixo}`, {
    headers: { authorization: "Bearer token-de-teste" },
    ...(corpo === undefined ? {} : { body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }),
  });
}

function periodoDeTeste(sobrescritas: Partial<PeriodoPreco> = {}): PeriodoPreco {
  return {
    id: "reveillon-2027",
    nome: "Réveillon",
    inicio: "2027-12-29",
    fim: "2028-01-02",
    diariaCentavos: 120_000,
    minNoites: 4,
    ...sobrescritas,
  };
}

/** Corpo do `PUT`: a configuração válida na `versao` que o banco tem. */
function corpoPut(sobrescritas: Partial<ConfigPrecos> & { versao?: number } = {}) {
  return { ...PRECOS_VALIDOS, versao: PRECOS_ARMAZENADOS.versao, ...sobrescritas };
}

/** Linha de tabela de `it.each`: nome, o que mudar na configuração, código esperado. */
type CasoDePrecos = [string, Partial<ConfigPrecos>, string];

function codigosDe(corpo: { erros?: Array<{ codigo: string }>; avisos?: Array<{ codigo: string }> }, lista: "erros" | "avisos") {
  return (corpo[lista] ?? []).map((problema) => problema.codigo);
}

/** `fotoId` válido como ULID (26 caracteres, alfabeto de Crockford) a partir de um número. */
function idFoto(n: number): string {
  return `01HQFT${String(n).padStart(20, "0")}`;
}

function foto(n: number, ordem: number, principal = false): Foto {
  return {
    fotoId: idFoto(n),
    chave: `midia/casas/${CASA_ID}/${idFoto(n)}-a3f9c1.webp`,
    largura: 1600,
    altura: 1067,
    bytes: 100_000,
    legenda: `Legenda ${n}`,
    textoAlternativo: `Alt ${n}`,
    ordem,
    principal,
    enviadaEm: "2026-10-11T18:04:00-03:00",
  };
}

function eventoFoto(metodo: string, caminho: string, corpo?: unknown): APIGatewayProxyEventV2 {
  return criarEvento(metodo, caminho, {
    headers: { authorization: "Bearer token-de-teste" },
    ...(corpo === undefined
      ? {}
      : { body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }),
  });
}

const CASA_COM_FOTOS: Casa = {
  ...CASA_EXISTENTE,
  fotos: [foto(1, 10, true), foto(2, 20), foto(3, 30)],
};

describe("PUT /api/admin/casas/{casaId}/fotos/ordem (UC-A03, A3)", () => {
  const rota = `/api/admin/casas/${CASA_ID}/fotos/ordem`;

  beforeEach(() => {
    obterCasa.mockResolvedValue(CASA_COM_FOTOS);
  });

  it("grava a nova ordem de uma vez, com ordens de 10 em 10 (RN15), e devolve a galeria", async () => {
    const nova = [idFoto(3), idFoto(1), idFoto(2)];

    const resposta = await handler(eventoFoto("PUT", rota, { ordem: nova }));

    expect(resposta.statusCode).toBe(200);
    const { fotos } = JSON.parse(resposta.body as string) as { fotos: Foto[] };
    expect(fotos.map((f) => [f.fotoId, f.ordem])).toEqual([
      [idFoto(3), 10],
      [idFoto(1), 20],
      [idFoto(2), 30],
    ]);
    expect(substituirFotos).toHaveBeenCalledWith(
      CASA_ID,
      fotos,
      CASA_COM_FOTOS.versao,
      expect.any(String),
      ADMIN.sub,
    );
    expect(substituirFotos).toHaveBeenCalledTimes(1);
  });

  it("lista que omite uma foto → 400, sem gravar (não pode apagar foto em silêncio)", async () => {
    const resposta = await handler(eventoFoto("PUT", rota, { ordem: [idFoto(1), idFoto(2)] }));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "ENTRADA_INVALIDA" });
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("lista com id repetido → 400", async () => {
    const resposta = await handler(
      eventoFoto("PUT", rota, { ordem: [idFoto(1), idFoto(1), idFoto(2)] }),
    );

    expect(resposta.statusCode).toBe(400);
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("lista com id de foto de outra casa → 400", async () => {
    const resposta = await handler(
      eventoFoto("PUT", rota, { ordem: [idFoto(1), idFoto(2), idFoto(99)] }),
    );

    expect(resposta.statusCode).toBe(400);
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("corpo sem `ordem`, ids que não são ULID ou mais de 40 itens → 400 antes de ler o banco", async () => {
    for (const corpo of [
      {},
      { ordem: "x" },
      { ordem: ["não-é-ulid"] },
      { ordem: Array.from({ length: 41 }, (_, n) => idFoto(n)) },
    ]) {
      const resposta = await handler(eventoFoto("PUT", rota, corpo));
      expect(resposta.statusCode).toBe(400);
    }
    expect(obterCasa).not.toHaveBeenCalled();
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("casa inexistente → 404", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoFoto("PUT", rota, { ordem: [] }));

    expect(resposta.statusCode).toBe(404);
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("conflito de versão vindo do banco vira 409", async () => {
    substituirFotos.mockRejectedValue(new ErroHttp(409, "CONFLITO_VERSAO", "Recarregue."));

    const resposta = await handler(
      eventoFoto("PUT", rota, { ordem: [idFoto(1), idFoto(2), idFoto(3)] }),
    );

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "CONFLITO_VERSAO" });
  });

  it("GET/POST na mesma rota não reordenam (só PUT)", async () => {
    const resposta = await handler(eventoFoto("POST", rota, { ordem: [] }));

    expect(resposta.statusCode).toBe(404);
    expect(substituirFotos).not.toHaveBeenCalled();
  });
});

describe("PUT /api/admin/casas/{casaId}/fotos/{fotoId} (UC-A03, A4/A5)", () => {
  const rota = (n: number): string => `/api/admin/casas/${CASA_ID}/fotos/${idFoto(n)}`;

  beforeEach(() => {
    obterCasa.mockResolvedValue(CASA_COM_FOTOS);
  });

  it("altera texto alternativo e legenda, preservando o resto", async () => {
    const resposta = await handler(
      eventoFoto("PUT", rota(2), { textoAlternativo: "Varanda ao entardecer", legenda: "" }),
    );

    expect(resposta.statusCode).toBe(200);
    const { fotos } = JSON.parse(resposta.body as string) as { fotos: Foto[] };
    expect(fotos.find((f) => f.fotoId === idFoto(2))).toEqual({
      ...foto(2, 20),
      textoAlternativo: "Varanda ao entardecer",
      legenda: "",
    });
    expect(fotos.find((f) => f.fotoId === idFoto(1))).toEqual(foto(1, 10, true));
    expect(substituirFotos).toHaveBeenCalledWith(
      CASA_ID,
      fotos,
      CASA_COM_FOTOS.versao,
      expect.any(String),
      ADMIN.sub,
    );
  });

  it("marcar principal desmarca a anterior na MESMA escrita (RN7)", async () => {
    const resposta = await handler(eventoFoto("PUT", rota(3), { principal: true }));

    expect(resposta.statusCode).toBe(200);
    expect(substituirFotos).toHaveBeenCalledTimes(1);
    const gravadas = substituirFotos.mock.calls[0]?.[1] as Foto[];
    expect(gravadas.filter((f) => f.principal).map((f) => f.fotoId)).toEqual([idFoto(3)]);
  });

  it("texto alternativo vazio → 400 (RN5, E7)", async () => {
    const resposta = await handler(eventoFoto("PUT", rota(1), { textoAlternativo: "" }));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      erro: "ENTRADA_INVALIDA",
      detalhes: { campos: ["textoAlternativo"] },
    });
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("corpo vazio ou com campos desconhecidos apenas → 400 (nada a alterar)", async () => {
    for (const corpo of [{}, { chave: "midia/casas/outra/x.webp" }]) {
      const resposta = await handler(eventoFoto("PUT", rota(1), corpo));
      expect(resposta.statusCode).toBe(400);
    }
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("não deixa alterar `chave` nem `fotoId` por esta rota (campos extras são ignorados)", async () => {
    const resposta = await handler(
      eventoFoto("PUT", rota(1), {
        legenda: "Nova",
        chave: "midia/casas/OUTRA/x.webp",
        fotoId: idFoto(99),
      }),
    );

    expect(resposta.statusCode).toBe(200);
    const gravadas = substituirFotos.mock.calls[0]?.[1] as Foto[];
    expect(gravadas[0]?.chave).toBe(foto(1, 10).chave);
    expect(gravadas[0]?.fotoId).toBe(idFoto(1));
  });

  it("foto inexistente → 404", async () => {
    const resposta = await handler(eventoFoto("PUT", rota(99), { legenda: "x" }));

    expect(resposta.statusCode).toBe(404);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "NAO_ENCONTRADO" });
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("fotoId fora do formato ULID → mesmo 404", async () => {
    const resposta = await handler(
      eventoFoto("PUT", `/api/admin/casas/${CASA_ID}/fotos/qualquer-coisa`, { legenda: "x" }),
    );

    expect(resposta.statusCode).toBe(404);
    expect(substituirFotos).not.toHaveBeenCalled();
  });

  it("casa inexistente → 404", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoFoto("PUT", rota(1), { legenda: "x" }));

    expect(resposta.statusCode).toBe(404);
  });

  it("conflito de versão vindo do banco vira 409", async () => {
    substituirFotos.mockRejectedValue(new ErroHttp(409, "CONFLITO_VERSAO", "Recarregue."));

    const resposta = await handler(eventoFoto("PUT", rota(1), { legenda: "x" }));

    expect(resposta.statusCode).toBe(409);
  });

  it("PUT em /fotos/upload não é tratado como edição de foto", async () => {
    const resposta = await handler(
      eventoFoto("PUT", `/api/admin/casas/${CASA_ID}/fotos/upload`, { legenda: "x" }),
    );

    expect(resposta.statusCode).toBe(404);
    expect(substituirFotos).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/admin/casas/{casaId}/fotos/{fotoId} (UC-A03, A6)", () => {
  const rota = (n: number): string => `/api/admin/casas/${CASA_ID}/fotos/${idFoto(n)}`;

  beforeEach(() => {
    obterCasa.mockResolvedValue(CASA_COM_FOTOS);
  });

  it("remove do item e apaga o objeto do S3, nesta ordem", async () => {
    const resposta = await handler(eventoFoto("DELETE", rota(2)));

    expect(resposta.statusCode).toBe(200);
    const { fotos } = JSON.parse(resposta.body as string) as { fotos: Foto[] };
    expect(fotos.map((f) => f.fotoId)).toEqual([idFoto(1), idFoto(3)]);
    expect(substituirFotos).toHaveBeenCalledWith(
      CASA_ID,
      fotos,
      CASA_COM_FOTOS.versao,
      expect.any(String),
      ADMIN.sub,
    );
    expect(apagarObjeto).toHaveBeenCalledWith(foto(2, 20).chave);
    expect(substituirFotos.mock.invocationCallOrder[0]).toBeLessThan(
      apagarObjeto.mock.invocationCallOrder[0] as number,
    );
  });

  it("excluir a principal promove a primeira da ordem e devolve a galeria já atualizada (E11)", async () => {
    const resposta = await handler(eventoFoto("DELETE", rota(1)));

    const { fotos } = JSON.parse(resposta.body as string) as { fotos: Foto[] };
    expect(fotos.filter((f) => f.principal).map((f) => f.fotoId)).toEqual([idFoto(2)]);
  });

  it("falha do S3 não impede a exclusão: 200 e a foto sai da galeria (E10)", async () => {
    apagarObjeto.mockRejectedValue(new Error("S3 fora do ar"));

    const resposta = await handler(eventoFoto("DELETE", rota(2)));

    expect(resposta.statusCode).toBe(200);
    expect(substituirFotos).toHaveBeenCalled();
  });

  it("falha do banco NÃO apaga o objeto (a casa continuaria apontando para um arquivo inexistente)", async () => {
    substituirFotos.mockRejectedValue(new ErroHttp(409, "CONFLITO_VERSAO", "Recarregue."));

    const resposta = await handler(eventoFoto("DELETE", rota(2)));

    expect(resposta.statusCode).toBe(409);
    expect(apagarObjeto).not.toHaveBeenCalled();
  });

  it("excluir a única foto de casa ATIVA é permitido (caso 13)", async () => {
    obterCasa.mockResolvedValue({ ...CASA_EXISTENTE, status: "ATIVA", fotos: [foto(1, 10, true)] });

    const resposta = await handler(eventoFoto("DELETE", rota(1)));

    expect(resposta.statusCode).toBe(200);
    expect(JSON.parse(resposta.body as string)).toEqual({ fotos: [] });
  });

  it("foto inexistente → 404, sem gravar nem apagar nada", async () => {
    const resposta = await handler(eventoFoto("DELETE", rota(99)));

    expect(resposta.statusCode).toBe(404);
    expect(substituirFotos).not.toHaveBeenCalled();
    expect(apagarObjeto).not.toHaveBeenCalled();
  });

  it("fotoId fora do formato ULID → 404", async () => {
    const resposta = await handler(
      eventoFoto("DELETE", `/api/admin/casas/${CASA_ID}/fotos/../../x`),
    );

    expect(resposta.statusCode).toBe(404);
    expect(apagarObjeto).not.toHaveBeenCalled();
  });

  it("casa inexistente → 404", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoFoto("DELETE", rota(1)));

    expect(resposta.statusCode).toBe(404);
    expect(apagarObjeto).not.toHaveBeenCalled();
  });
});

describe("conflito de versão na galeria: releitura e nova tentativa", () => {
  const rota = (n: number): string => `/api/admin/casas/${CASA_ID}/fotos/${idFoto(n)}`;
  const conflito = (): ErroHttp => new ErroHttp(409, "CONFLITO_VERSAO", "Recarregue.");

  beforeEach(() => {
    obterCasa.mockResolvedValue(CASA_COM_FOTOS);
  });

  it("um conflito é absorvido: relê a casa, regrava com a versão nova e responde 200", async () => {
    obterCasa
      .mockResolvedValueOnce({ ...CASA_COM_FOTOS, versao: 3 })
      .mockResolvedValueOnce({ ...CASA_COM_FOTOS, versao: 4 });
    substituirFotos.mockRejectedValueOnce(conflito()).mockResolvedValueOnce(undefined);

    const resposta = await handler(eventoFoto("PUT", rota(1), { legenda: "Nova" }));

    expect(resposta.statusCode).toBe(200);
    expect(obterCasa).toHaveBeenCalledTimes(2);
    expect(substituirFotos).toHaveBeenCalledTimes(2);
    expect(substituirFotos.mock.calls.map((chamada) => chamada[2])).toEqual([3, 4]);
  });

  it("reaplica sobre os dados relidos: a alteração concorrente não é desfeita", async () => {
    const fotoOutraAbaEditou = { ...foto(2, 20), legenda: "Editada pela outra gravação" };
    obterCasa.mockResolvedValueOnce(CASA_COM_FOTOS).mockResolvedValueOnce({
      ...CASA_COM_FOTOS,
      versao: 4,
      fotos: [foto(1, 10, true), fotoOutraAbaEditou, foto(3, 30)],
    });
    substituirFotos.mockRejectedValueOnce(conflito()).mockResolvedValueOnce(undefined);

    await handler(eventoFoto("PUT", rota(1), { textoAlternativo: "Novo texto" }));

    const gravadas = substituirFotos.mock.calls[1]?.[1] as Foto[];
    expect(gravadas[0]?.textoAlternativo).toBe("Novo texto");
    expect(gravadas[1]?.legenda).toBe("Editada pela outra gravação");
  });

  it("conflito persistente esgota 3 tentativas e responde 409", async () => {
    substituirFotos.mockRejectedValue(conflito());

    const resposta = await handler(eventoFoto("PUT", rota(1), { legenda: "x" }));

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "CONFLITO_VERSAO" });
    expect(substituirFotos).toHaveBeenCalledTimes(3);
    expect(obterCasa).toHaveBeenCalledTimes(3);
  });

  it("se a foto sumiu entre as tentativas, a releitura responde 404 em vez de regravar", async () => {
    obterCasa.mockResolvedValueOnce(CASA_COM_FOTOS).mockResolvedValueOnce({
      ...CASA_COM_FOTOS,
      versao: 4,
      fotos: [foto(1, 10, true), foto(3, 30)],
    });
    substituirFotos.mockRejectedValueOnce(conflito());

    const resposta = await handler(eventoFoto("PUT", rota(2), { legenda: "x" }));

    expect(resposta.statusCode).toBe(404);
    expect(substituirFotos).toHaveBeenCalledTimes(1);
  });

  it("a ordem enviada deixa de valer se uma foto foi excluída no meio: 400, sem regravar", async () => {
    obterCasa.mockResolvedValueOnce(CASA_COM_FOTOS).mockResolvedValueOnce({
      ...CASA_COM_FOTOS,
      versao: 4,
      fotos: [foto(1, 10, true), foto(3, 30)],
    });
    substituirFotos.mockRejectedValueOnce(conflito());

    const resposta = await handler(
      eventoFoto("PUT", `/api/admin/casas/${CASA_ID}/fotos/ordem`, {
        ordem: [idFoto(3), idFoto(2), idFoto(1)],
      }),
    );

    expect(resposta.statusCode).toBe(400);
    expect(substituirFotos).toHaveBeenCalledTimes(1);
  });

  it("exclusão com conflito apaga o objeto do S3 uma única vez, só depois de gravar", async () => {
    substituirFotos.mockRejectedValueOnce(conflito()).mockResolvedValueOnce(undefined);

    const resposta = await handler(eventoFoto("DELETE", rota(2)));

    expect(resposta.statusCode).toBe(200);
    expect(apagarObjeto).toHaveBeenCalledTimes(1);
    expect(apagarObjeto).toHaveBeenCalledWith(foto(2, 20).chave);
  });

  it("erro que não é conflito de versão não é repetido", async () => {
    substituirFotos.mockRejectedValue(new Error("DynamoDB fora do ar"));

    await expect(handler(eventoFoto("PUT", rota(1), { legenda: "x" }))).rejects.toThrow(
      "DynamoDB fora do ar",
    );
    expect(substituirFotos).toHaveBeenCalledTimes(1);
  });

  it("texto alternativo só com espaços → 400 (RN5), antes de ler o banco", async () => {
    const resposta = await handler(eventoFoto("PUT", rota(1), { textoAlternativo: "   " }));

    expect(resposta.statusCode).toBe(400);
    expect(obterCasa).not.toHaveBeenCalled();
  });
});

describe("GET /api/admin/casas/{casaId}/precos (UC-A04)", () => {
  it("devolve a configuração com versao, valido e avisos", async () => {
    const resposta = await handler(eventoPrecos("GET", CASA_ID));

    expect(resposta.statusCode).toBe(200);
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      diariaBaseCentavos: 50_000,
      versao: 7,
      valido: true,
      avisos: [],
      atualizadoEm: "2026-10-11T18:04:00-03:00",
      atualizadoPor: "01HQOUTROADMIN",
    });
  });

  it("casa recém-criada (padrão zerado, versao 0) volta valido: false", async () => {
    obterPrecosArmazenados.mockResolvedValue({
      config: { ...PRECOS_VALIDOS, diariaBaseCentavos: 0 },
      versao: 0,
      atualizadoEm: undefined,
      atualizadoPor: undefined,
    });

    const corpo = JSON.parse((await handler(eventoPrecos("GET", CASA_ID))).body as string);

    expect(corpo).toMatchObject({ versao: 0, valido: false });
  });

  it("responde 404 quando a casa não existe", async () => {
    obterPrecosArmazenados.mockResolvedValue(undefined);

    const resposta = await handler(eventoPrecos("GET", CASA_ID));

    expect(resposta.statusCode).toBe(404);
  });
});

describe("PUT /api/admin/casas/{casaId}/precos (UC-A04)", () => {
  it("1. salva configuração válida: 200, versão nova, publicacaoPendente", async () => {
    const resposta = await handler(eventoPrecos("PUT", CASA_ID, corpoPut()));

    expect(resposta.statusCode).toBe(200);
    expect(salvarPrecos).toHaveBeenCalledWith(
      CASA_ID,
      PRECOS_VALIDOS, // sem o campo `versao`, que é do controle otimista, não da configuração
      PRECOS_ARMAZENADOS,
      ADMIN.sub,
      expect.any(String),
    );
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      precos: { diariaBaseCentavos: 50_000, versao: 8, atualizadoPor: ADMIN.sub },
      avisos: [],
      reservasFuturasAfetadas: 0,
      publicacaoPendente: true,
    });
  });

  it("21. versao antiga → 409 CONFLITO_VERSAO, sem salvar", async () => {
    const resposta = await handler(eventoPrecos("PUT", CASA_ID, corpoPut({ versao: 6 })));

    expect(resposta.statusCode).toBe(409);
    expect(JSON.parse(resposta.body as string)).toMatchObject({ erro: "CONFLITO_VERSAO" });
    expect(salvarPrecos).not.toHaveBeenCalled();
  });

  it("propaga o 409 quando outra aba salva entre a leitura e a escrita", async () => {
    salvarPrecos.mockRejectedValue(new ErroHttp(409, "CONFLITO_VERSAO", "outra aba"));

    const resposta = await handler(eventoPrecos("PUT", CASA_ID, corpoPut()));

    expect(resposta.statusCode).toBe(409);
  });

  it.each([
    ["5. diária base zero", { diariaBaseCentavos: 0 }, "DIARIA_BASE_OBRIGATORIA"],
    [
      "6. diária base de R$ 200.000,00 (teto de sanidade)",
      { diariaBaseCentavos: 20_000_000 },
      "VALOR_INVALIDO",
    ],
    [
      "7. temporada com fim antes do início",
      { temporadas: [periodoDeTeste({ inicio: "2027-07-31", fim: "2027-07-01" })] },
      "PERIODO_INVERTIDO",
    ],
    [
      "8. minNoites 0 em temporada",
      { temporadas: [periodoDeTeste({ minNoites: 0 })] },
      "PERIODO_MIN_NOITES_INVALIDO",
    ],
    ["9. hospedesInclusos acima da capacidade", { hospedesInclusos: 10 }, "HOSPEDES_INCLUSOS_INVALIDO"],
    ["10. maxNoites 90", { maxNoites: 90 }, "MAX_NOITES_INVALIDO"],
    ["minNoitesPadrao 0", { minNoitesPadrao: 0 }, "MIN_NOITES_PADRAO_INVALIDO"],
    ["hospedesInclusos 0", { hospedesInclusos: 0 }, "HOSPEDES_INCLUSOS_INVALIDO"],
    [
      "E9. id de período duplicado",
      {
        feriados: [periodoDeTeste(), periodoDeTeste({ inicio: "2028-03-01", fim: "2028-03-02" })],
      },
      "PERIODO_ID_DUPLICADO",
    ],
  ] satisfies CasoDePrecos[])("%s → 422 CONFIGURACAO_INVALIDA, sem salvar", async (_nome, mudanca, codigo) => {
    const resposta = await handler(eventoPrecos("PUT", CASA_ID, corpoPut(mudanca)));

    expect(resposta.statusCode).toBe(422);
    const corpo = JSON.parse(resposta.body as string);
    expect(corpo.erro).toBe("CONFIGURACAO_INVALIDA");
    expect(corpo.detalhes.erros.map((e: { codigo: string }) => e.codigo)).toContain(codigo);
    expect(salvarPrecos).not.toHaveBeenCalled();
  });

  it.each([
    [
      "11. dois feriados sobrepostos",
      {
        feriados: [
          periodoDeTeste(),
          periodoDeTeste({ id: "ano-novo-2028", nome: "Ano Novo", inicio: "2028-01-01", fim: "2028-01-03" }),
        ],
      },
      "PERIODOS_SOBREPOSTOS",
    ],
    [
      "12. diária de temporada 15× a base",
      { temporadas: [periodoDeTeste({ diariaCentavos: 750_000 })] },
      "DIARIA_MUITO_ALTA",
    ],
    [
      "13. temporada inteiramente no passado",
      { temporadas: [periodoDeTeste({ inicio: "2024-07-01", fim: "2024-07-31" })] },
      "PERIODO_NO_PASSADO",
    ],
  ] satisfies CasoDePrecos[])("%s → 200 + aviso, e salva mesmo assim", async (_nome, mudanca, codigo) => {
    const resposta = await handler(eventoPrecos("PUT", CASA_ID, corpoPut(mudanca)));

    expect(resposta.statusCode).toBe(200);
    expect(codigosDe(JSON.parse(resposta.body as string), "avisos")).toContain(codigo);
    expect(salvarPrecos).toHaveBeenCalledTimes(1);
  });

  it("recusa diária fracionária como 400 (dinheiro nunca entra como float)", async () => {
    const resposta = await handler(eventoPrecos("PUT", CASA_ID, corpoPut({ diariaBaseCentavos: 500.5 })));

    expect(resposta.statusCode).toBe(400);
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      erro: "ENTRADA_INVALIDA",
      detalhes: { campos: ["diariaBaseCentavos"] },
    });
    expect(salvarPrecos).not.toHaveBeenCalled();
  });

  it("recusa corpo sem versao como 400", async () => {
    const { versao: _versao, ...semVersao } = corpoPut();

    const resposta = await handler(eventoPrecos("PUT", CASA_ID, semVersao));

    expect(resposta.statusCode).toBe(400);
  });

  it("responde 404 quando a casa não existe", async () => {
    obterPrecosArmazenados.mockResolvedValue(undefined);

    const resposta = await handler(eventoPrecos("PUT", CASA_ID, corpoPut()));

    expect(resposta.statusCode).toBe(404);
    expect(salvarPrecos).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/casas/{casaId}/precos/validar (UC-A04, simulador)", () => {
  // Sex 05/03/2027 a seg 08/03: sex e sáb (fim de semana, R$ 650) + dom (base, R$ 500).
  const SIMULACAO = { checkin: "2027-03-05", checkout: "2027-03-08", hospedes: 6 };

  it("14. simula com a configuração enviada, sem salvar", async () => {
    const resposta = await handler(
      eventoPrecos("POST", CASA_ID, { ...PRECOS_VALIDOS, simulacao: SIMULACAO }, "/validar"),
    );

    expect(resposta.statusCode).toBe(200);
    const corpo = JSON.parse(resposta.body as string);
    expect(corpo).toMatchObject({ valido: true, erros: [], erroCotacao: null });
    // 650 + 650 + 500 de diárias + R$ 250 de limpeza.
    expect(corpo.cotacao).toMatchObject({ noites: 3, totalCentavos: 205_000 });
    expect(salvarPrecos).not.toHaveBeenCalled();
  });

  it("o simulador usa a configuração NÃO salva, não a do banco", async () => {
    const resposta = await handler(
      eventoPrecos(
        "POST",
        CASA_ID,
        { ...PRECOS_VALIDOS, diariaFimDeSemanaCentavos: 100_000, simulacao: SIMULACAO },
        "/validar",
      ),
    );

    // 1000 + 1000 + 500 + 250 de limpeza — o banco tem fim de semana a R$ 650.
    expect(JSON.parse(resposta.body as string).cotacao.totalCentavos).toBe(275_000);
  });

  it("sem simulacao devolve só erros e avisos, com cotacao null", async () => {
    const corpo = JSON.parse(
      (await handler(eventoPrecos("POST", CASA_ID, PRECOS_VALIDOS, "/validar"))).body as string,
    );

    expect(corpo).toMatchObject({ valido: true, cotacao: null, erroCotacao: null });
  });

  it("configuração com erro: valido false, erros listados e nenhuma cotação", async () => {
    const resposta = await handler(
      eventoPrecos(
        "POST",
        CASA_ID,
        { ...PRECOS_VALIDOS, diariaBaseCentavos: 0, simulacao: SIMULACAO },
        "/validar",
      ),
    );

    const corpo = JSON.parse(resposta.body as string);
    expect(resposta.statusCode).toBe(200);
    expect(corpo).toMatchObject({ valido: false, cotacao: null });
    expect(codigosDe(corpo, "erros")).toContain("DIARIA_BASE_OBRIGATORIA");
  });

  it("estadia inválida para a casa volta como erroCotacao, não como 4xx", async () => {
    const resposta = await handler(
      eventoPrecos(
        "POST",
        CASA_ID,
        { ...PRECOS_VALIDOS, simulacao: { ...SIMULACAO, hospedes: 20 } },
        "/validar",
      ),
    );

    expect(resposta.statusCode).toBe(200);
    expect(JSON.parse(resposta.body as string)).toMatchObject({
      valido: true,
      cotacao: null,
      erroCotacao: { erro: "CAPACIDADE_EXCEDIDA" },
    });
  });

  it("devolve os avisos junto da cotação", async () => {
    const corpo = JSON.parse(
      (
        await handler(
          eventoPrecos(
            "POST",
            CASA_ID,
            {
              ...PRECOS_VALIDOS,
              temporadas: [periodoDeTeste({ diariaCentavos: 750_000 })],
              simulacao: SIMULACAO,
            },
            "/validar",
          ),
        )
      ).body as string,
    );

    expect(codigosDe(corpo, "avisos")).toContain("DIARIA_MUITO_ALTA");
    expect(corpo.cotacao).not.toBeNull();
  });

  it("responde 404 quando a casa não existe", async () => {
    obterCasa.mockResolvedValue(undefined);

    const resposta = await handler(eventoPrecos("POST", CASA_ID, PRECOS_VALIDOS, "/validar"));

    expect(resposta.statusCode).toBe(404);
  });

  it("recusa corpo inválido como 400", async () => {
    const resposta = await handler(eventoPrecos("POST", CASA_ID, { diariaBaseCentavos: "500" }, "/validar"));

    expect(resposta.statusCode).toBe(400);
  });
});
