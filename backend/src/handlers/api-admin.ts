/**
 * Lambda `api-admin`: rotas do backoffice, `/api/admin/*`, atrás da Function URL.
 *
 * RN8 (UC-A01): **toda** requisição a `/api/admin/*` passa por `exigirAdmin` antes
 * de qualquer leitura ou escrita — por isso a verificação acontece antes do
 * roteamento, não dentro de cada rota.
 *
 * Uma rota por entrega:
 *
 * - `POST /api/admin/casas` — UC-A02
 * - `GET`/`PUT /api/admin/config` — UC-A13
 * - `POST /api/admin/reservas`, `PUT /api/admin/reservas/{id}` — UC-A11 (reserva manual)
 * - `PUT /api/admin/casas/{casaId}` — UC-A02
 * - `POST /api/admin/casas/{casaId}/status` — UC-A02
 * - `GET /api/admin/casas`, `GET /api/admin/casas/{casaId}` — UC-A02
 * - `DELETE /api/admin/casas/{casaId}` — UC-A02 (fecha o CRUD)
 * - `POST /api/admin/casas/{casaId}/fotos/upload` — UC-A03 (presigned POST)
 * - `POST`/`GET /api/admin/bloqueios`, `DELETE /api/admin/bloqueios/{bloqueioId}` — UC-A05
 * - `PUT .../fotos/ordem`, `PUT`/`DELETE .../fotos/{fotoId}` — UC-A03 (gestão da galeria)
 * - `POST /api/admin/casas/{casaId}/fotos` — UC-A03 (registro com verificação de
 *   magic number)
 * - `GET`/`PUT /api/admin/casas/{casaId}/precos` e `POST .../precos/validar` — UC-A04
 *   (esta entrega; histórico, restauração, reajuste em % e cópia entre casas ainda
 *   não têm rota)
 * - (demais rotas de outros UCs de backoffice: a seguir)
 */

import { randomBytes } from "node:crypto";

import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { ulid } from "ulid";

import {
  LIMITE_FOTOS_POR_CASA,
  TAMANHO_MAX_FOTO_BYTES,
  TIPOS_FOTO_ACEITOS,
  alterarStatusCasaSchema,
  casaEdicaoSchema,
  casaEntradaSchema,
  construirChaveFoto,
  editarFotoSchema,
  ehUlid,
  fotoUploadSchema,
  ordemFotosSchema,
  precosEdicaoSchema,
  registrarFotoSchema,
  validarPrecosSchema,
  type Casa,
  type Foto,
  type ProblemaConfig,
  type ResumoAdminDaCasa,
  type TipoFotoAceito,
} from "@recanto/shared";

import { detectarTipoPorMagicNumber, extrairDimensoes } from "../domain/fotos";
import { editarFoto, excluirFoto, reordenarFotos } from "../domain/galeria";
import {
  ROTA_FILA_POR_ID,
  ROTA_RESERVA_ACAO,
  ROTA_RESERVA_POR_ID,
  cancelarReservaAdminHandler,
  confirmarReservaHandler,
  estenderPrazoHandler,
  listarFilaAdminHandler,
  listarReservasHandler,
  obterReservaAdminHandler,
  recusarReservaHandler,
  removerEntradaDaFilaHandler,
} from "./admin-reservas";
import { obterConfigHandler, salvarConfigHandler } from "./admin-config";
import { criarReservaManualHandler, editarReservaHandler } from "./admin-reserva-manual";
import { criarBloqueioHandler, listarBloqueiosHandler, removerBloqueioHandler } from "./admin-bloqueios";
import { avaliarCompletudeParaAtivar, ehEdicaoDeSlugPermitida } from "../domain/casas";
import { formatarInstanteIso, hojeEmSaoPaulo } from "../domain/datas";
import { calcularCotacao, ehErroCotacao, validarConfigPrecos } from "../domain/precos";
import { criarVerificadorAdmin, exigirAdmin, type Identidade, type VerificadorAdmin } from "../lib/auth";
import {
  alterarStatusCasa,
  apagarHistoricoPrecos,
  atualizarCasa,
  criarCasa,
  erroConflitoVersaoPrecos,
  excluirCasa,
  existeOcupacaoFutura,
  listarCasas,
  obterCasa,
  obterConfigGeral,
  obterConfigPrecos,
  obterPrecosArmazenados,
  registrarFoto,
  salvarPrecos,
  substituirFotos,
} from "../lib/db";
import { ErroHttp } from "../lib/erros";
import { lerCorpoJson, respostaErro, respostaJson } from "../lib/http";
import { apagarObjeto, criarPresignedPostFoto, lerInicioObjeto, obterMetadadosObjeto } from "../lib/s3";

const ROTA_CASA_POR_ID = /^\/api\/admin\/casas\/([^/]+)$/;
const ROTA_STATUS_CASA = /^\/api\/admin\/casas\/([^/]+)\/status$/;
const ROTA_UPLOAD_FOTO = /^\/api\/admin\/casas\/([^/]+)\/fotos\/upload$/;
const ROTA_FOTOS = /^\/api\/admin\/casas\/([^/]+)\/fotos$/;
const ROTA_ORDEM_FOTOS = /^\/api\/admin\/casas\/([^/]+)\/fotos\/ordem$/;
const ROTA_FOTO_POR_ID = /^\/api\/admin\/casas\/([^/]+)\/fotos\/([^/]+)$/;
const ROTA_BLOQUEIO_POR_ID = /^\/api\/admin\/bloqueios\/([^/]+)$/;
const ROTA_PRECOS = /^\/api\/admin\/casas\/([^/]+)\/precos$/;
const ROTA_PRECOS_VALIDAR = /^\/api\/admin\/casas\/([^/]+)\/precos\/validar$/;

let verificadorAdmin: VerificadorAdmin | undefined;

/**
 * Criado uma vez, no primeiro uso — não em escopo de módulo. `criarVerificadorAdmin`
 * lança de forma síncrona se `USER_POOL_ID`/`USER_POOL_CLIENT_ID` não estiverem no
 * ambiente (ver o cabeçalho de `lib/auth.ts`); isso quebraria a importação deste
 * arquivo em todo teste e no bundle do esbuild, onde essas variáveis não existem.
 * Em produção, só a primeira invocação de cada container paga esse custo — as
 * próximas reaproveitam o cache de JWKS do verificador.
 */
function obterVerificadorAdmin(): VerificadorAdmin {
  verificadorAdmin ??= criarVerificadorAdmin();
  return verificadorAdmin;
}

export async function handler(
  evento: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const identidade = await exigirAdmin(evento, obterVerificadorAdmin());

    const metodo = evento.requestContext.http.method;
    const caminho = evento.rawPath;

    if (metodo === "POST" && caminho === "/api/admin/casas") {
      return await criarCasaHandler(evento, identidade);
    }

    if (caminho === "/api/admin/bloqueios") {
      if (metodo === "POST") return await criarBloqueioHandler(evento, identidade);
      if (metodo === "GET") return await listarBloqueiosHandler(evento);
    }

    if (metodo === "GET" && caminho === "/api/admin/config") return await obterConfigHandler();
    if (metodo === "PUT" && caminho === "/api/admin/config") return await salvarConfigHandler(evento, identidade);
    if (metodo === "GET" && caminho === "/api/admin/reservas") return await listarReservasHandler(evento);
    if (metodo === "POST" && caminho === "/api/admin/reservas") return await criarReservaManualHandler(evento, identidade);
    if (metodo === "GET" && caminho === "/api/admin/fila") return await listarFilaAdminHandler(evento);

    const acaoMatch = metodo === "POST" ? ROTA_RESERVA_ACAO.exec(caminho) : null;
    if (acaoMatch !== null) {
      const id = acaoMatch[1] as string;
      switch (acaoMatch[2]) {
        case "confirmar":
          return await confirmarReservaHandler(id, evento, identidade);
        case "recusar":
          return await recusarReservaHandler(id, evento, identidade);
        case "cancelar":
          return await cancelarReservaAdminHandler(id, evento, identidade);
        default:
          return await estenderPrazoHandler(id, evento, identidade);
      }
    }
    const reservaMatch = metodo === "GET" ? ROTA_RESERVA_POR_ID.exec(caminho) : null;
    if (reservaMatch !== null) return await obterReservaAdminHandler(reservaMatch[1] as string);
    const edicaoMatch = metodo === "PUT" ? ROTA_RESERVA_POR_ID.exec(caminho) : null;
    if (edicaoMatch !== null) return await editarReservaHandler(edicaoMatch[1] as string, evento, identidade);
    const filaMatch = metodo === "DELETE" ? ROTA_FILA_POR_ID.exec(caminho) : null;
    if (filaMatch !== null) return await removerEntradaDaFilaHandler(filaMatch[1] as string);

    const bloqueioMatch = metodo === "DELETE" ? ROTA_BLOQUEIO_POR_ID.exec(caminho) : null;
    if (bloqueioMatch !== null) {
      return await removerBloqueioHandler(bloqueioMatch[1] as string);
    }

    if (metodo === "GET" && caminho === "/api/admin/casas") {
      return await listarCasasHandler();
    }

    const statusMatch = metodo === "POST" ? ROTA_STATUS_CASA.exec(caminho) : null;
    if (statusMatch !== null) {
      const casaId = statusMatch[1] as string;
      return await alterarStatusCasaHandler(evento, casaId, identidade);
    }

    const uploadMatch = metodo === "POST" ? ROTA_UPLOAD_FOTO.exec(caminho) : null;
    if (uploadMatch !== null) {
      const casaId = uploadMatch[1] as string;
      return await criarUploadFotoHandler(evento, casaId);
    }

    const fotosMatch = metodo === "POST" ? ROTA_FOTOS.exec(caminho) : null;
    if (fotosMatch !== null) {
      const casaId = fotosMatch[1] as string;
      return await registrarFotoHandler(evento, casaId, identidade);
    }

    const ordemFotosMatch = metodo === "PUT" ? ROTA_ORDEM_FOTOS.exec(caminho) : null;
    if (ordemFotosMatch !== null) {
      const casaId = ordemFotosMatch[1] as string;
      return await reordenarFotosHandler(evento, casaId, identidade);
    }

    const fotoMatch =
      metodo === "PUT" || metodo === "DELETE" ? ROTA_FOTO_POR_ID.exec(caminho) : null;
    if (fotoMatch !== null) {
      const casaId = fotoMatch[1] as string;
      const fotoId = fotoMatch[2] as string;
      if (metodo === "PUT") return await editarFotoHandler(evento, casaId, fotoId, identidade);
      return await excluirFotoHandler(casaId, fotoId, identidade);
    }

    const precosMatch = metodo === "GET" || metodo === "PUT" ? ROTA_PRECOS.exec(caminho) : null;
    if (precosMatch !== null) {
      const casaId = precosMatch[1] as string;
      if (metodo === "GET") return await obterPrecosHandler(casaId);
      return await atualizarPrecosHandler(evento, casaId, identidade);
    }

    const validarPrecosMatch = metodo === "POST" ? ROTA_PRECOS_VALIDAR.exec(caminho) : null;
    if (validarPrecosMatch !== null) {
      const casaId = validarPrecosMatch[1] as string;
      return await validarPrecosHandler(evento, casaId);
    }

    const casaMatch =
      metodo === "PUT" || metodo === "GET" || metodo === "DELETE"
        ? ROTA_CASA_POR_ID.exec(caminho)
        : null;
    if (casaMatch !== null) {
      const casaId = casaMatch[1] as string;
      if (metodo === "PUT") return await atualizarCasaHandler(evento, casaId, identidade);
      if (metodo === "GET") return await obterCasaHandler(casaId);
      return await excluirCasaHandler(casaId);
    }

    return respostaErro(404, "NAO_ENCONTRADO", "Rota não encontrada.");
  } catch (erro) {
    if (erro instanceof ErroHttp) {
      return respostaErro(erro.statusCode, erro.codigo, erro.message, erro.detalhes);
    }
    throw erro;
  }
}

/**
 * `POST /api/admin/casas` (UC-A02): cria a casa, o índice de slug e os preços
 * padrão numa transação (`lib/db.ts#criarCasa`).
 *
 * RN1: a casa nasce em `RASCUNHO` **sempre** — `status` no corpo é só forma
 * (o mesmo schema serve à edição, onde os três valores são válidos); aqui o
 * valor enviado é ignorado, nunca rejeitado.
 */
async function criarCasaHandler(
  evento: APIGatewayProxyEventV2,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = casaEntradaSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados da casa inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }

  const agora = formatarInstanteIso(new Date());
  const casa: Casa = {
    ...entrada.data,
    status: "RASCUNHO",
    casaId: ulid(),
    fotos: [],
    tokenIcal: randomBytes(32).toString("base64url"),
    publicacaoPendente: false,
    versao: 0,
    criadoEm: agora,
    atualizadoEm: agora,
    atualizadoPor: identidade.sub,
  };

  await criarCasa(casa);

  return respostaJson(201, casa);
}

/**
 * `PUT /api/admin/casas/{casaId}` (UC-A02, E9): edita a casa. `status` nunca
 * muda por aqui — só por `POST .../status` (que valida RN7, "ao menos 1 foto,
 * preços válidos..."); permitir `status` neste corpo sem essa validação
 * deixaria o admin ativar uma casa incompleta passando pela rota errada.
 *
 * RN4: o slug só pode mudar enquanto a casa está em `RASCUNHO`
 * (`ehEdicaoDeSlugPermitida`) — verificado antes de qualquer escrita, não
 * depois de tentar e falhar.
 */
async function atualizarCasaHandler(
  evento: APIGatewayProxyEventV2,
  casaId: string,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = casaEdicaoSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados da casa inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }

  const casaExistente = await obterCasa(casaId);
  if (casaExistente === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  if (!ehEdicaoDeSlugPermitida(casaExistente.status, casaExistente.slug, entrada.data.slug)) {
    return respostaErro(
      422,
      "SLUG_IMUTAVEL",
      "O endereço desta casa não pode mais ser alterado depois de publicada.",
    );
  }

  const casaAtualizada: Casa = {
    ...entrada.data,
    status: casaExistente.status,
    casaId: casaExistente.casaId,
    fotos: casaExistente.fotos,
    tokenIcal: casaExistente.tokenIcal,
    publicacaoPendente: true, // RN12: qualquer alteração marca publicação pendente
    versao: entrada.data.versao + 1,
    criadoEm: casaExistente.criadoEm,
    atualizadoEm: formatarInstanteIso(new Date()),
    atualizadoPor: identidade.sub,
  };

  await atualizarCasa(casaAtualizada, entrada.data.versao, casaExistente.slug);

  return respostaJson(200, casaAtualizada);
}

/**
 * `POST /api/admin/casas/{casaId}/status` (UC-A02): fecha o ciclo
 * `RASCUNHO` → `ATIVA` ↔ `INATIVA`.
 *
 * `RASCUNHO` nunca é um destino válido aqui — é só o estado de nascimento
 * (RN1). Sem essa restrição, voltar uma casa publicada a `RASCUNHO` e editá-la
 * de novo seria uma forma de contornar `ehEdicaoDeSlugPermitida` (RN4): o
 * modelo não tem um campo "já foi publicada" dedicado, só o proxy `status !==
 * RASCUNHO` (ver `dominio/casas.ts`), e esse proxy só funciona se nada nunca
 * levar o status de volta para lá.
 *
 * RN7: ativar exige ao menos 1 foto, foto principal, texto alternativo em
 * todas e preços válidos — `avaliarCompletudeParaAtivar` decide, não esta
 * função; o que falta vai em `detalhes.faltando` do `422`.
 */
async function alterarStatusCasaHandler(
  evento: APIGatewayProxyEventV2,
  casaId: string,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = alterarStatusCasaSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }

  if (entrada.data.status === "RASCUNHO") {
    return respostaErro(400, "ENTRADA_INVALIDA", "Uma casa não pode voltar a rascunho.", {
      campos: ["status"],
    });
  }

  const casaExistente = await obterCasa(casaId);
  if (casaExistente === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  if (entrada.data.status === "ATIVA") {
    const precos = await obterConfigPrecos(casaId);
    const precosValidos = precos !== undefined && validarConfigPrecos(precos).erros.length === 0;
    const completude = avaliarCompletudeParaAtivar({
      resumo: casaExistente.resumo,
      descricao: casaExistente.descricao,
      fotos: casaExistente.fotos,
      precosValidos,
    });
    if (!completude.completa) {
      return respostaErro(422, "CASA_INCOMPLETA", "A casa não está pronta para ativar.", {
        faltando: completude.faltando,
      });
    }
  }

  const agora = formatarInstanteIso(new Date());
  await alterarStatusCasa(casaId, entrada.data.status, identidade.sub, agora);

  return respostaJson(200, {
    ...casaExistente,
    status: entrada.data.status,
    versao: casaExistente.versao + 1,
    publicacaoPendente: true,
    atualizadoEm: agora,
    atualizadoPor: identidade.sub,
  });
}

/**
 * `POST /api/admin/casas/{casaId}/fotos/upload` (UC-A03): devolve o presigned
 * POST que autoriza o navegador a enviar o arquivo direto ao S3
 * (`lib/s3.ts#criarPresignedPostFoto`), sem passar por esta Lambda.
 *
 * RN1: recusa a 41ª foto aqui, antes de gerar qualquer presigned — gerar uma
 * policy válida para um upload que o registro (`registrarFotoHandler`, mais
 * abaixo) teria que recusar de qualquer forma seria dar ao navegador uma
 * falsa confirmação. Esta checagem é só UX (falha rápido); a autoritativa é
 * a condição `size(fotos) < :limite` em `lib/db.ts#registrarFoto`, no
 * momento em que a foto de fato entra no array.
 *
 * RN2: `contentType` fora da allowlist (ex.: SVG) é `422 TIPO_NAO_SUPORTADO`,
 * não `400 ENTRADA_INVALIDA` — é regra de negócio, não forma, por isso não
 * está em `fotoUploadSchema` (`z.enum()` misturaria as duas camadas; ver o
 * comentário do próprio schema).
 */
async function criarUploadFotoHandler(
  evento: APIGatewayProxyEventV2,
  casaId: string,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = fotoUploadSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados do upload inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }

  if (!TIPOS_FOTO_ACEITOS.includes(entrada.data.contentType as TipoFotoAceito)) {
    return respostaErro(
      422,
      "TIPO_NAO_SUPORTADO",
      "Este tipo de arquivo não é aceito. Envie WebP, JPEG ou PNG.",
    );
  }
  const contentType = entrada.data.contentType as TipoFotoAceito;

  const casa = await obterCasa(casaId);
  if (casa === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  if (casa.fotos.length >= LIMITE_FOTOS_POR_CASA) {
    return respostaErro(
      422,
      "LIMITE_FOTOS",
      `Limite de ${LIMITE_FOTOS_POR_CASA} fotos por casa atingido.`,
    );
  }

  const fotoId = ulid();
  const sufixoAleatorio = randomBytes(3).toString("hex");
  const chave = construirChaveFoto(casaId, fotoId, contentType, sufixoAleatorio);

  const presigned = await criarPresignedPostFoto(chave, contentType, new Date());

  return respostaJson(200, presigned);
}

/**
 * `POST /api/admin/casas/{casaId}/fotos` (UC-A03): registra uma foto já
 * enviada ao S3 pelo presigned POST, após verificar de verdade o que está
 * lá — nunca confiando no que o navegador declarou no upload.
 * docs/03-tecnico/07-armazenamento-de-imagens.md descreve os quatro passos:
 *
 * 1. `HeadObject` (`lib/s3.ts#obterMetadadosObjeto`): o objeto existe? o
 *    tamanho está dentro do teto de RN3? o `Content-Type` armazenado está
 *    na allowlist de RN2?
 * 2. Lê os bytes iniciais (`lerInicioObjeto`) e confere o magic number
 *    (RN13, `domain/fotos.ts#detectarTipoPorMagicNumber`) contra o
 *    `Content-Type` do passo 1 — se não casar, apaga o objeto e `400
 *    ARQUIVO_INVALIDO` (E5): alguém subiu algo que não é a imagem que diz ser.
 * 3. Extrai largura/altura do próprio arquivo (RN14, `extrairDimensoes`) —
 *    se falhar, mesmo tratamento do passo 2 (arquivo structuralmente inválido).
 * 4. Grava a foto no item da casa (`lib/db.ts#registrarFoto`).
 *
 * RN1 é verificada **duas vezes**: aqui, como UX (falha antes de gastar os
 * `HeadObject`/`GetObject` dos passos 1-2), e de novo, autoritativamente, na
 * condição da escrita de `registrarFoto` — a mesma razão de
 * `criarUploadFotoHandler` acima ter a sua própria checagem de UX.
 *
 * A chave no corpo é verificada contra o prefixo `midia/casas/<casaId>/`
 * (RN11) antes de qualquer chamada ao S3: sem isso, o admin de uma casa
 * poderia registrar a foto já enviada de **outra** casa, já que `chave` é
 * só forma no schema (depende do `casaId` da URL para validar o prefixo).
 *
 * RN7 (exclusividade de `principal`): se a nova foto é `principal`, as
 * demais são desmarcadas na mesma escrita — nunca em duas chamadas, que
 * deixariam uma janela com zero ou duas principais.
 */
async function registrarFotoHandler(
  evento: APIGatewayProxyEventV2,
  casaId: string,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = registrarFotoSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados da foto inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }

  const casa = await obterCasa(casaId);
  if (casa === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  if (casa.fotos.length >= LIMITE_FOTOS_POR_CASA) {
    return respostaErro(
      422,
      "LIMITE_FOTOS",
      `Limite de ${LIMITE_FOTOS_POR_CASA} fotos por casa atingido.`,
    );
  }

  if (!entrada.data.chave.startsWith(`midia/casas/${casaId}/`)) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Esta chave não pertence a esta casa.", {
      campos: ["chave"],
    });
  }

  const metadados = await obterMetadadosObjeto(entrada.data.chave);
  if (metadados === undefined) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Nenhum arquivo foi enviado para esta chave.", {
      campos: ["chave"],
    });
  }
  if (metadados.bytes > TAMANHO_MAX_FOTO_BYTES) {
    return respostaErro(400, "ENTRADA_INVALIDA", "O arquivo enviado excede o limite de tamanho.");
  }
  if (
    metadados.contentType === undefined ||
    !TIPOS_FOTO_ACEITOS.includes(metadados.contentType as TipoFotoAceito)
  ) {
    return respostaErro(
      422,
      "TIPO_NAO_SUPORTADO",
      "Este tipo de arquivo não é aceito. Envie WebP, JPEG ou PNG.",
    );
  }
  const contentType = metadados.contentType as TipoFotoAceito;

  const inicioDoArquivo = await lerInicioObjeto(entrada.data.chave);

  if (detectarTipoPorMagicNumber(inicioDoArquivo) !== contentType) {
    await apagarObjetoBestEffort(entrada.data.chave);
    return respostaErro(
      400,
      "ARQUIVO_INVALIDO",
      "Este arquivo não é uma imagem válida.",
    );
  }

  const dimensoes = extrairDimensoes(inicioDoArquivo);
  if (dimensoes === undefined) {
    await apagarObjetoBestEffort(entrada.data.chave);
    return respostaErro(
      400,
      "ARQUIVO_INVALIDO",
      "Não foi possível processar esta imagem.",
    );
  }

  const principal = entrada.data.principal ?? false;
  const fotosExistentes = principal
    ? casa.fotos.map((foto) => ({ ...foto, principal: false }))
    : casa.fotos;
  const proximaOrdem =
    casa.fotos.length === 0 ? 10 : Math.max(...casa.fotos.map((foto) => foto.ordem)) + 10;

  const novaFoto: Foto = {
    fotoId: ulid(),
    chave: entrada.data.chave,
    largura: dimensoes.largura,
    altura: dimensoes.altura,
    bytes: metadados.bytes,
    legenda: entrada.data.legenda ?? "",
    textoAlternativo: entrada.data.textoAlternativo,
    ordem: proximaOrdem,
    principal,
    enviadaEm: formatarInstanteIso(new Date()),
  };

  await registrarFoto(
    casaId,
    [...fotosExistentes, novaFoto],
    casa.versao,
    formatarInstanteIso(new Date()),
    identidade.sub,
  );

  return respostaJson(201, novaFoto);
}

/** Quantas vezes uma alteração da galeria é tentada antes de devolver o `409`. */
const TENTATIVAS_ALTERACAO_GALERIA = 3;

/** O que `alterarGaleria` espera de quem calcula a nova galeria: a galeria nova
 * (mais um dado extra para a resposta) ou uma resposta de erro pronta. */
type NovaGaleria<T> =
  | { fotos: Foto[]; extra: T }
  | { resposta: APIGatewayProxyStructuredResultV2 };

/**
 * O esqueleto comum das três rotas de gestão da galeria: ler a casa, calcular a
 * nova galeria com uma função pura de `domain/galeria.ts` e gravar com a versão
 * lida. É o único lugar que grava `fotos` por substituição, para que uma rota
 * futura não esqueça a condição de versão.
 *
 * Conflito de versão é tentado de novo, relendo a casa: o admin salva um campo
 * por vez ao sair do foco (A5), então duas gravações da MESMA aba disputam a
 * mesma versão. Reler e reaplicar é seguro porque `calcular` é pura e parte
 * dos dados recém-lidos — se o que o admin pediu deixou de fazer sentido (a
 * foto foi excluída no meio), o próprio `calcular` responde 404/400. Esgotadas
 * as tentativas, o `409` sobe ao cliente.
 *
 * O cliente não envia a versão que viu, então isto NÃO detecta uma aba
 * desatualizada: protege contra gravações concorrentes dentro do servidor, e
 * as validações do domínio (lista de ordem desatualizada → 400, foto excluída
 * → 404) cobrem os casos perigosos de uma aba velha.
 */
async function alterarGaleria<T>(
  casaId: string,
  identidade: Identidade,
  calcular: (fotos: Foto[]) => NovaGaleria<T>,
): Promise<NovaGaleria<T>> {
  for (let tentativa = 1; ; tentativa += 1) {
    const casa = await obterCasa(casaId);
    if (casa === undefined) {
      return { resposta: respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.") };
    }

    const nova = calcular(casa.fotos);
    if ("resposta" in nova) return nova;

    try {
      await substituirFotos(
        casaId,
        nova.fotos,
        casa.versao,
        formatarInstanteIso(new Date()),
        identidade.sub,
      );
      return nova;
    } catch (erro) {
      const ehConflito = erro instanceof ErroHttp && erro.codigo === "CONFLITO_VERSAO";
      if (!ehConflito || tentativa >= TENTATIVAS_ALTERACAO_GALERIA) throw erro;
    }
  }
}

/**
 * `PUT /api/admin/casas/{casaId}/fotos/ordem` (UC-A03, A3): salva a nova ordem
 * numa única escrita. A lista precisa ser exatamente o conjunto de fotos da
 * casa (ver `reordenarFotos`); caso contrário `400`, sem gravar nada.
 * Responde com a galeria inteira, já com as ordens reescritas de 10 em 10.
 */
async function reordenarFotosHandler(
  evento: APIGatewayProxyEventV2,
  casaId: string,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = ordemFotosSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Lista de fotos inválida.", {
      campos: ["ordem"],
    });
  }

  const resultado = await alterarGaleria(casaId, identidade, (fotos) => {
    const reordenadas = reordenarFotos(fotos, entrada.data.ordem);
    if (!reordenadas.ok) {
      return {
        resposta: respostaErro(
          400,
          "ENTRADA_INVALIDA",
          "A lista deve conter todas as fotos da casa, cada uma uma única vez.",
          { campos: ["ordem"] },
        ),
      };
    }
    return { fotos: reordenadas.fotos, extra: undefined };
  });
  if ("resposta" in resultado) return resultado.resposta;
  return respostaJson(200, { fotos: resultado.fotos });
}

/**
 * `PUT /api/admin/casas/{casaId}/fotos/{fotoId}` (UC-A03, A4/A5): altera texto
 * alternativo, legenda e/ou foto principal. Marcar principal desmarca a
 * anterior na mesma escrita (RN7, em `editarFoto`).
 *
 * `fotoId` fora do formato ULID dá o mesmo 404 de uma foto que não existe: o
 * valor vem da URL e não precisa chegar ao banco para saber que não casa com
 * nada.
 */
async function editarFotoHandler(
  evento: APIGatewayProxyEventV2,
  casaId: string,
  fotoId: string,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = editarFotoSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados da foto inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }

  const resultado = await alterarGaleria(casaId, identidade, (fotosAtuais) => {
    const editadas = ehUlid(fotoId) ? editarFoto(fotosAtuais, fotoId, entrada.data) : undefined;
    if (editadas === undefined) {
      return { resposta: respostaErro(404, "NAO_ENCONTRADO", "Foto não encontrada.") };
    }
    return { fotos: editadas, extra: undefined };
  });
  if ("resposta" in resultado) return resultado.resposta;
  return respostaJson(200, { fotos: resultado.fotos });
}

/**
 * `DELETE /api/admin/casas/{casaId}/fotos/{fotoId}` (UC-A03, A6): remove a foto
 * do item da casa e depois apaga o objeto do S3.
 *
 * A ordem importa: primeiro o banco, depois o S3. Se o S3 falhar (E10), sobra
 * um objeto órfão que não é referenciado por nada — custa frações de centavo.
 * Na ordem inversa, uma falha do banco deixaria a casa apontando para um
 * arquivo que já não existe, e a vitrine mostraria imagem quebrada.
 *
 * Excluir a principal promove a primeira da ordem (RN9/E11), por isso a
 * resposta traz a galeria inteira.
 */
async function excluirFotoHandler(
  casaId: string,
  fotoId: string,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const resultado = await alterarGaleria<Foto>(casaId, identidade, (fotosAtuais) => {
    const exclusao = ehUlid(fotoId) ? excluirFoto(fotosAtuais, fotoId) : undefined;
    if (exclusao === undefined) {
      return { resposta: respostaErro(404, "NAO_ENCONTRADO", "Foto não encontrada.") };
    }
    return { fotos: exclusao.fotos, extra: exclusao.removida };
  });
  if ("resposta" in resultado) return resultado.resposta;

  await apagarObjetoBestEffort(resultado.extra.chave);
  return respostaJson(200, { fotos: resultado.fotos });
}

/** `apagarObjeto` é best-effort nesta rota (E5): a resposta `400
 * ARQUIVO_INVALIDO` não pode depender de o S3 confirmar a exclusão — ver o
 * comentário de `lib/s3.ts#apagarObjeto`. */
async function apagarObjetoBestEffort(chave: string): Promise<void> {
  try {
    await apagarObjeto(chave);
  } catch {
    // Objeto órfão: custa frações de centavo, não é referenciado por nada
    // (a foto nunca chegou a ser registrada). Sem logger neste projeto
    // ainda (lib/log.ts não existe) — nada a fazer além de seguir.
  }
}

/**
 * `GET /api/admin/casas` (UC-A02): a lista da vitrine do backoffice, na ordem
 * de exibição (`GSI1SK`, já ordenada por `ordem` — `lib/db.ts#listarCasas`
 * não precisa reordenar nada).
 *
 * `completa`/`temPrecos` são calculados aqui, não guardados no item: é o que
 * permite à lista mostrar "pronta para ativar" sem uma segunda chamada por
 * casa (mesmo raciocínio de `completude` em `POST .../status`). Isso custa
 * um `GetItem` de preços por casa — aceitável com o número de casas de uma
 * única fazenda, não escalaria para um catálogo grande.
 *
 * `reservasAtivas` é sempre `0`: não é um valor inventado, é o estado real
 * de um sistema sem nenhuma reserva ainda (`POST /api/solicitacoes`, Fase 2,
 * não existe). Atualizar quando esse UC nascer.
 */
async function listarCasasHandler(): Promise<APIGatewayProxyStructuredResultV2> {
  const casas = await listarCasas();

  const linhas = await Promise.all(
    casas.map(async (casa) => {
      const precos = await obterConfigPrecos(casa.casaId);
      const precosValidos = precos !== undefined && validarConfigPrecos(precos).erros.length === 0;
      const completude = avaliarCompletudeParaAtivar({
        resumo: casa.resumo,
        descricao: casa.descricao,
        fotos: casa.fotos,
        precosValidos,
      });
      const fotoPrincipal = casa.fotos.find((foto) => foto.principal);

      const linha: ResumoAdminDaCasa = {
        casaId: casa.casaId,
        slug: casa.slug,
        nome: casa.nome,
        status: casa.status,
        ordem: casa.ordem,
        destaque: casa.destaque,
        capacidadeMaxima: casa.capacidadeMaxima,
        totalFotos: casa.fotos.length,
        publicacaoPendente: casa.publicacaoPendente,
        temPrecos: precosValidos,
        completa: completude.completa,
        ...(fotoPrincipal === undefined ? {} : { fotoPrincipalUrl: `/${fotoPrincipal.chave}` }),
        reservasAtivas: 0,
        atualizadoEm: casa.atualizadoEm,
      };
      return linha;
    }),
  );

  return respostaJson(200, { casas: linhas });
}

/**
 * `GET /api/admin/casas/{casaId}` (UC-A02): a casa completa, incluindo
 * `enderecoCompleto` e `tokenIcal` — ao contrário de uma futura rota pública
 * (RN11), isto é o backoffice, para o próprio admin.
 */
async function obterCasaHandler(casaId: string): Promise<APIGatewayProxyStructuredResultV2> {
  const casa = await obterCasa(casaId);
  if (casa === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }
  return respostaJson(200, casa);
}

/**
 * `DELETE /api/admin/casas/{casaId}` (UC-A02, RN14): fecha o CRUD.
 *
 * RN14/E5: casa com ocupação futura (reserva, bloqueio ou importação de
 * iCal — tudo que vive em `OCUPACAO#<casaId>`) não pode ser excluída,
 * `409 CASA_COM_RESERVAS`. `existeOcupacaoFutura` é uma verificação real,
 * não um placeholder: nenhum desses UCs escreve `OCUPACAO#` ainda, então
 * hoje ela sempre devolve `false` — mas quando UC-P04/bloqueios nascerem,
 * esta rota já respeita RN14 sem precisar de mudança nenhuma aqui.
 */
async function excluirCasaHandler(casaId: string): Promise<APIGatewayProxyStructuredResultV2> {
  const casaExistente = await obterCasa(casaId);
  if (casaExistente === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  const temOcupacaoFutura = await existeOcupacaoFutura(casaId, hojeEmSaoPaulo(new Date()));
  if (temOcupacaoFutura) {
    return respostaErro(
      409,
      "CASA_COM_RESERVAS",
      "Esta casa tem reservas ou bloqueios ativos. Desative-a em vez de excluir.",
    );
  }

  await excluirCasa(casaExistente);
  await apagarHistoricoPrecos(casaId);
  // Sem isto, cada casa excluída deixaria suas fotos órfãs no S3 para sempre.
  await Promise.all(casaExistente.fotos.map((foto) => apagarObjetoBestEffort(foto.chave)));

  return respostaJson(200, { casaId });
}

/** Formato de `erros[]`/`avisos[]` do contrato de UC-A04: `campos` é uma lista,
 * mesmo quando o domínio aponta um campo só. */
function paraProblemaDeApi(problema: ProblemaConfig): {
  codigo: string;
  mensagem: string;
  campos: string[];
} {
  return { codigo: problema.codigo, mensagem: problema.mensagem, campos: [problema.campo] };
}

/**
 * `GET /api/admin/casas/{casaId}/precos` (UC-A04): a configuração salva, com
 * `versao` (para o `PUT`), e `valido`/`avisos` calculados na hora — nunca
 * guardados, para não ficarem desatualizados se as regras mudarem.
 */
async function obterPrecosHandler(casaId: string): Promise<APIGatewayProxyStructuredResultV2> {
  const precos = await obterPrecosArmazenados(casaId);
  if (precos === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  const { erros, avisos } = validarConfigPrecos(precos.config, hojeEmSaoPaulo(new Date()));
  return respostaJson(200, {
    ...precos.config,
    versao: precos.versao,
    valido: erros.length === 0,
    avisos: avisos.map(paraProblemaDeApi),
    atualizadoEm: precos.atualizadoEm,
    atualizadoPor: precos.atualizadoPor,
  });
}

/**
 * `PUT /api/admin/casas/{casaId}/precos` (UC-A04). `validarConfigPrecos` é a
 * mesma função do navegador, aqui com autoridade: **erro** bloqueia (`422
 * CONFIGURACAO_INVALIDA`), **aviso** salva e volta na resposta (E6–E8).
 *
 * RN12: nada aqui toca em reservas — os valores ficam congelados no item de
 * cada reserva. `reservasFuturasAfetadas` é `0` fixo até existir reserva de
 * verdade, mesmo critério de `reservasAtivas` em `GET /casas`.
 */
async function atualizarPrecosHandler(
  evento: APIGatewayProxyEventV2,
  casaId: string,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = precosEdicaoSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados de preços inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }
  const { versao, ...config } = entrada.data;

  const anterior = await obterPrecosArmazenados(casaId);
  if (anterior === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }
  if (versao !== anterior.versao) throw erroConflitoVersaoPrecos();

  const { erros, avisos } = validarConfigPrecos(config, hojeEmSaoPaulo(new Date()));
  if (erros.length > 0) {
    return respostaErro(422, "CONFIGURACAO_INVALIDA", "A configuração de preços é inválida.", {
      erros: erros.map(paraProblemaDeApi),
    });
  }

  const agora = formatarInstanteIso(new Date());
  const novaVersao = await salvarPrecos(casaId, config, anterior, identidade.sub, agora);

  return respostaJson(200, {
    precos: { ...config, versao: novaVersao, atualizadoEm: agora, atualizadoPor: identidade.sub },
    avisos: avisos.map(paraProblemaDeApi),
    reservasFuturasAfetadas: 0,
    publicacaoPendente: true,
  });
}

/**
 * `POST /api/admin/casas/{casaId}/precos/validar` (UC-A04): valida e simula **sem
 * salvar** — alimenta o simulador embutido, que mostra o efeito antes de o admin
 * confirmar (a defesa contra "R$ 500 digitado como 50000").
 *
 * A cotação só é calculada se a configuração não tem erro: com erro, a cotação
 * seria sobre números que o próprio `PUT` recusaria. Erro da cotação em si
 * (antecedência mínima, capacidade...) volta em `erroCotacao`, não como `4xx` —
 * a validação da configuração deu certo, só a estadia simulada é que não vale.
 */
async function validarPrecosHandler(
  evento: APIGatewayProxyEventV2,
  casaId: string,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = validarPrecosSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados de preços inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }
  const { simulacao, ...config } = entrada.data;

  if ((await obterCasa(casaId)) === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  const hoje = hojeEmSaoPaulo(new Date());
  const { erros, avisos } = validarConfigPrecos(config, hoje);

  let cotacao = null;
  let erroCotacao = null;
  if (simulacao !== undefined && erros.length === 0) {
    const resultado = calcularCotacao(config, {
      ...simulacao,
      hoje,
      configGeral: await obterConfigGeral(),
    });
    if (ehErroCotacao(resultado)) {
      erroCotacao = { erro: resultado.erro, mensagem: resultado.mensagem };
    } else {
      cotacao = resultado;
    }
  }

  return respostaJson(200, {
    valido: erros.length === 0,
    erros: erros.map(paraProblemaDeApi),
    avisos: avisos.map(paraProblemaDeApi),
    cotacao,
    erroCotacao,
  });
}
