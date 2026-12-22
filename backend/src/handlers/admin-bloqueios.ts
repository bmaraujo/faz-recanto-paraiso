/**
 * Rotas de bloqueio de datas do backoffice (UC-A05). Não é um ponto de entrada
 * de Lambda: `api-admin.ts` autentica (RN8) e roteia para estas funções.
 *
 * - `POST   /api/admin/bloqueios`
 * - `GET    /api/admin/bloqueios?casaId=&de=&ate=`
 * - `DELETE /api/admin/bloqueios/{bloqueioId}`
 *
 * Nenhuma destas rotas envia e-mail (RN12) nem registra o `motivo` em log.
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { ulid } from "ulid";

import {
  compararDatas,
  consultaBloqueiosSchema,
  criarBloqueioSchema,
  ehUlid,
  formatarInstanteIso,
  hojeEmSaoPaulo,
  somarMeses,
  type Casa,
} from "@recanto/shared";

import {
  MAX_MESES_LISTAGEM_BLOQUEIOS,
  calcularNoitesDoBloqueio,
  decidirBloqueio,
  ehBloqueioNoPassado,
  mensagemDeConflito,
  noitesProprias,
  type Bloqueio,
} from "../domain/bloqueios";
import type { Identidade } from "../lib/auth";
import {
  consultarOcupacoesDetalhadas,
  criarBloqueio,
  listarBloqueiosDaCasa,
  obterBloqueio,
  removerBloqueio,
} from "../lib/bloqueios";
import { listarCasas, obterCasa } from "../lib/db";
import { ErroHttp } from "../lib/erros";
import { lerCorpoJson, respostaErro, respostaJson } from "../lib/http";

/**
 * Quantas vezes uma escrita é refeita quando uma noite muda de dono entre a
 * leitura e a transação. Cada volta relê o estado atual, então o resultado
 * (sucesso ou `409` com os conflitos novos) sempre reflete o que está no banco.
 */
const TENTATIVAS_ESCRITA = 3;

/**
 * `POST /api/admin/bloqueios` (UC-A05).
 *
 * Ordem das checagens: forma (400) → período (422) → casa (404) → ocupação
 * (409). A leitura das ocupações serve à MENSAGEM do `409`; quem garante que
 * nunca se sobrescreve reserva é a condição da transação em `criarBloqueio`.
 */
export async function criarBloqueioHandler(
  evento: APIGatewayProxyEventV2,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const entrada = criarBloqueioSchema.safeParse(corpo.dados);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados do bloqueio inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }
  const { casaId, inicio, fim, motivo } = entrada.data;

  const periodo = calcularNoitesDoBloqueio(inicio, fim);
  if (!periodo.ok) {
    return respostaErro(422, periodo.erro.codigo, periodo.erro.mensagem, { campos: ["inicio", "fim"] });
  }

  const casa = await obterCasa(casaId);
  if (casa === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  for (let tentativa = 1; tentativa <= TENTATIVAS_ESCRITA; tentativa += 1) {
    const agora = new Date();
    const ocupacoes = await consultarOcupacoesDetalhadas(casaId, inicio, fim);
    const decisao = decidirBloqueio(
      periodo.noites,
      ocupacoes,
      agora,
      entrada.data.ignorarNoitesBloqueadas === true,
    );
    if (!decisao.ok) {
      return respostaErro(409, "DATAS_INDISPONIVEIS", mensagemDeConflito(decisao.conflitos), {
        conflitos: decisao.conflitos,
      });
    }

    const bloqueio: Bloqueio = {
      bloqueioId: ulid(),
      casaId,
      inicio,
      fim,
      motivo,
      noites: decisao.noitesParaBloquear,
      criadoEm: formatarInstanteIso(agora),
      criadoPor: identidade.sub,
    };

    if ((await criarBloqueio(bloqueio, bloqueio.criadoEm)) === "OK") {
      return respostaJson(201, {
        ...bloqueio,
        totalNoites: bloqueio.noites.length,
        noitesIgnoradas: decisao.noitesIgnoradas,
        avisos: ehBloqueioNoPassado(inicio, hojeEmSaoPaulo(agora))
          ? [{ codigo: "BLOQUEIO_NO_PASSADO", mensagem: "Este bloqueio começa em uma data que já passou." }]
          : [],
      });
    }
  }

  // Alguém ocupou uma noite a cada tentativa: devolve sem conflitos para não afirmar o que já não vale.
  return respostaErro(409, "DATAS_INDISPONIVEIS", mensagemDeConflito([]), { conflitos: [] });
}

/**
 * `GET /api/admin/bloqueios?casaId=&de=&ate=` (UC-A05).
 *
 * Sem `casaId`, junta as casas (poucas por fazenda) com uma consulta de índice
 * cada — nunca `Scan`. Sem datas, lista de hoje até 13 meses à frente; o
 * máximo é 13 meses para a consulta não varrer o histórico inteiro.
 */
export async function listarBloqueiosHandler(
  evento: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const consulta = consultaBloqueiosSchema.safeParse(evento.queryStringParameters ?? {});
  if (!consulta.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Filtros inválidos.", {
      campos: consulta.error.issues.map((problema) => problema.path.join(".")),
    });
  }

  const hoje = hojeEmSaoPaulo(new Date());
  const de = consulta.data.de ?? hoje;
  const ate = consulta.data.ate ?? somarMeses(de, MAX_MESES_LISTAGEM_BLOQUEIOS);

  if (compararDatas(ate, de) < 0) {
    return respostaErro(422, "INTERVALO_INVALIDO", "A data final não pode ser anterior à inicial.", {
      campos: ["de", "ate"],
    });
  }
  if (compararDatas(ate, somarMeses(de, MAX_MESES_LISTAGEM_BLOQUEIOS)) > 0) {
    return respostaErro(
      422,
      "INTERVALO_INVALIDO",
      `Consulte no máximo ${MAX_MESES_LISTAGEM_BLOQUEIOS} meses por vez.`,
      { campos: ["de", "ate"] },
    );
  }

  let casas: Casa[];
  if (consulta.data.casaId === undefined) {
    casas = await listarCasas();
  } else {
    const casa = await obterCasa(consulta.data.casaId);
    if (casa === undefined) {
      return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
    }
    casas = [casa];
  }

  const porCasa = await Promise.all(
    casas.map(async (casa) =>
      (await listarBloqueiosDaCasa(casa.casaId, de, ate)).map((bloqueio) => ({
        bloqueioId: bloqueio.bloqueioId,
        casaId: casa.casaId,
        casaNome: casa.nome,
        inicio: bloqueio.inicio,
        fim: bloqueio.fim,
        totalNoites: bloqueio.noites.length,
        motivo: bloqueio.motivo,
        criadoPor: bloqueio.criadoPor,
        criadoEm: bloqueio.criadoEm,
      })),
    ),
  );

  const bloqueios = porCasa
    .flat()
    .sort((a, b) => compararDatas(a.inicio, b.inicio) || a.casaNome.localeCompare(b.casaNome, "pt-BR"));

  return respostaJson(200, { bloqueios });
}

/**
 * `DELETE /api/admin/bloqueios/{bloqueioId}` (UC-A05).
 *
 * Idempotente (RN9/E7): um bloqueio que não existe mais responde `200` com
 * `noitesLiberadas: 0`. Só um id que nem tem formato de ULID dá `404` (E6) —
 * o UC pede as duas respostas para "bloqueio inexistente" e o teste de remover
 * duas vezes pede `200` nas duas; sem registro do que já foi removido, não dá
 * para distinguir "nunca existiu" de "já removido", e a idempotência vence.
 *
 * Só as noites que ainda pertencem a este bloqueio são apagadas (RN8/E9).
 */
export async function removerBloqueioHandler(
  bloqueioId: string,
): Promise<APIGatewayProxyStructuredResultV2> {
  if (!ehUlid(bloqueioId)) {
    return respostaErro(404, "NAO_ENCONTRADO", "Bloqueio não encontrado.");
  }

  for (let tentativa = 1; tentativa <= TENTATIVAS_ESCRITA; tentativa += 1) {
    const bloqueio = await obterBloqueio(bloqueioId);
    if (bloqueio === undefined) {
      return respostaJson(200, { bloqueioId, noitesLiberadas: 0 });
    }

    const ocupacoes = await consultarOcupacoesDetalhadas(bloqueio.casaId, bloqueio.inicio, bloqueio.fim);
    const proprias = noitesProprias(ocupacoes, bloqueioId);

    if ((await removerBloqueio(bloqueio, proprias)) === "OK") {
      return respostaJson(200, { bloqueioId, noitesLiberadas: proprias.length });
    }
  }

  throw new ErroHttp(
    409,
    "CONFLITO_VERSAO",
    "Este bloqueio foi alterado ao mesmo tempo. Tente novamente.",
  );
}
