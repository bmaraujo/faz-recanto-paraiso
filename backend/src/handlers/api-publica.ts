/**
 * Lambda `api-publica`: rotas publicas e anonimas de `/api/*`, atras do CloudFront
 * via Function URL (`AuthType: NONE`) - ver docs/03-tecnico/01-arquitetura.md.
 *
 * A Function URL fica exposta na internet; esta Lambda nunca confia em "veio do
 * CloudFront" para nenhuma decisao de seguranca.
 *
 * Uma rota por entrega, na ordem do plano de fases
 * (docs/06-planejamento/01-fases-e-criterios-de-aceite.md):
 *
 * - `GET /api/saude`                      — Fase 0
 * - `GET /api/casas/{id}/disponibilidade` — Fase 1
 * - `POST /api/cotacao`                   — Fase 1
 * - `GET /api/config-publica`             — Fase 1
 * - `GET /api/casas`                      — Fase 1 (UC-P01, esta entrega)
 * - `GET /api/casas/{slug}`               — Fase 1 (UC-P01, esta entrega)
 * - (demais rotas: Fase 2+)
 */

import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import { ehSlugValido, entradaCotacaoPublicaSchema } from "@recanto/shared";

import { formatarInstanteIso, hojeEmSaoPaulo } from "../domain/datas";
import { projetarConfigGeralPublica } from "../domain/configGeral";
import {
  ehErroConsultaDisponibilidade,
  classificarNoites,
  noitesOcupadasEm,
  validarIntervaloConsulta,
  verificarDisponibilidade,
  type OcupacaoNoite,
} from "../domain/disponibilidade";
import { calcularCotacao, ehErroCotacao } from "../domain/precos";
import { ordenarCasasParaVitrine, projetarCasaDetalhe, projetarCasaResumo } from "../domain/vitrine";
import { lerConfiguracaoAmbiente } from "../lib/config";
import {
  consultarOcupacoes,
  listarCasasAtivas,
  obterCasaPorSlug,
  obterConfigGeral,
  obterConfigPrecos,
  obterConfigPrecosDeCasas,
  obterStatusCasa,
  type ItemOcupacao,
} from "../lib/db";
import { decodificarCorpo, respostaErro, respostaJson } from "../lib/http";
import { renderizarMarkdownSeguro } from "../lib/markdown";
import {
  ROTA_FILA,
  ROTA_FILA_CANCELAR,
  cancelarEntradaHandler,
  entrarNaFilaHandler,
  obterEntradaHandler,
} from "./publica-fila";
import {
  ROTA_SOLICITACAO,
  ROTA_SOLICITACAO_CANCELAR,
  cancelarSolicitacaoHandler,
  criarSolicitacaoHandler,
  obterSolicitacaoHandler,
} from "./publica-solicitacoes";

const ROTA_DISPONIBILIDADE = /^\/api\/casas\/([^/]+)\/disponibilidade$/;
const ROTA_CASA_POR_SLUG = /^\/api\/casas\/([^/]+)$/;

/** Cache da vitrine no CloudFront e no navegador (docs/03-tecnico/03-api-publica.md). */
const CACHE_VITRINE = "public, max-age=300";

/** UC-P03: mais restritivo que o limite geral de 16 KB da API pública. */
const TAMANHO_MAX_CORPO_COTACAO_BYTES = 1024;

export async function handler(
  evento: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const metodo = evento.requestContext.http.method;
  const caminho = evento.rawPath;

  if (metodo === "GET" && caminho === "/api/saude") {
    return respostaSaude();
  }

  const casaMatch = metodo === "GET" ? ROTA_DISPONIBILIDADE.exec(caminho) : null;
  if (casaMatch !== null) {
    const casaId = casaMatch[1] as string;
    return respostaDisponibilidade(casaId, evento.queryStringParameters ?? {});
  }

  if (metodo === "GET" && caminho === "/api/casas") {
    return respostaListaCasas();
  }

  const slugMatch = metodo === "GET" ? ROTA_CASA_POR_SLUG.exec(caminho) : null;
  if (slugMatch !== null) {
    return respostaDetalheCasa(slugMatch[1] as string);
  }

  if (metodo === "POST" && caminho === "/api/cotacao") {
    return respostaCotacao(evento);
  }

  if (metodo === "GET" && caminho === "/api/config-publica") {
    return respostaConfigPublica();
  }

  if (metodo === "POST" && caminho === "/api/solicitacoes") {
    return criarSolicitacaoHandler(evento);
  }

  if (metodo === "POST" && caminho === "/api/fila") {
    return entrarNaFilaHandler(evento);
  }

  const cancelarFilaMatch = metodo === "POST" ? ROTA_FILA_CANCELAR.exec(caminho) : null;
  if (cancelarFilaMatch !== null) {
    return cancelarEntradaHandler(cancelarFilaMatch[1] as string, evento);
  }

  const filaMatch = metodo === "GET" ? ROTA_FILA.exec(caminho) : null;
  if (filaMatch !== null) {
    return obterEntradaHandler(filaMatch[1] as string, evento);
  }

  const cancelarMatch = metodo === "POST" ? ROTA_SOLICITACAO_CANCELAR.exec(caminho) : null;
  if (cancelarMatch !== null) {
    return cancelarSolicitacaoHandler(cancelarMatch[1] as string, evento);
  }

  const solicitacaoMatch = metodo === "GET" ? ROTA_SOLICITACAO.exec(caminho) : null;
  if (solicitacaoMatch !== null) {
    return obterSolicitacaoHandler(solicitacaoMatch[1] as string, evento);
  }

  return respostaErro(404, "NAO_ENCONTRADO", "Rota não encontrada.");
}

/** Converte os itens crus de `OCUPACAO#` em `OcupacaoNoite` — mesma forma nas duas rotas que leem ocupação. */
function paraOcupacoesNoite(itens: ItemOcupacao[]): OcupacaoNoite[] {
  return itens.map((item) => ({
    data: item.SK.slice("NOITE#".length),
    pendente: item.pendente,
    expiraEm: item.expiraEm,
  }));
}

/**
 * Health check: NUNCA consulta o banco (docs/03-tecnico/13-observabilidade.md) -
 * um health check que le o DynamoDB gasta leitura a cada verificacao e pode falhar
 * por throttle, criando alarme falso quando o resto do sistema esta saudavel.
 */
function respostaSaude(): APIGatewayProxyStructuredResultV2 {
  const { stage, versao } = lerConfiguracaoAmbiente();
  return respostaJson(200, {
    ok: true,
    stage,
    versao,
    em: formatarInstanteIso(new Date()),
  });
}

/**
 * `GET /api/casas/{casaId}/disponibilidade` (UC-P02): noites ocupadas de uma casa
 * num intervalo. Implementação em três passos, na ordem do contrato técnico:
 *
 * 1. valida `de`/`ate` (formato, ordem, limite de 13 meses);
 * 2. resolve a casa — só `ATIVA` responde, o resto é `404` (não revela rascunho);
 * 3. consulta as ocupações e aplica a regra de pendência vencida (R4).
 */
async function respostaDisponibilidade(
  casaId: string,
  querystring: Record<string, string | undefined>,
): Promise<APIGatewayProxyStructuredResultV2> {
  const intervalo = validarIntervaloConsulta(querystring.de, querystring.ate);
  if (ehErroConsultaDisponibilidade(intervalo)) {
    const status = intervalo.erro === "INTERVALO_MUITO_LONGO" ? 422 : 400;
    return respostaErro(status, intervalo.erro, intervalo.mensagem, intervalo.detalhes);
  }

  const status = await obterStatusCasa(casaId);
  if (status !== "ATIVA") {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  const { de, ate } = intervalo;
  const agora = new Date();
  const ocupacoes = await consultarOcupacoes(casaId, de, ate);
  // Três estados (ADR-014): ocupada (firme) e reservada (pré-reserva dentro do prazo);
  // o que não está em nenhuma lista está livre. Nenhuma das duas revela quem ou até quando.
  const { ocupadas: noitesOcupadas, reservadas: noitesReservadas } = classificarNoites(
    paraOcupacoesNoite(ocupacoes),
    agora,
  );

  return respostaJson(
    200,
    { casaId, de, ate, noitesOcupadas, noitesReservadas, geradoEm: formatarInstanteIso(agora) },
    { "cache-control": "public, max-age=60" },
  );
}

/**
 * `POST /api/cotacao` (UC-P03): recalcula a cotação no servidor e informa se as
 * datas estão disponíveis. Nunca falha por indisponibilidade — responde `200` com
 * `disponivel: false` (A6): a tela precisa mostrar o preço e a indisponibilidade
 * juntos, não um erro.
 */
async function respostaCotacao(
  evento: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpoBruto = decodificarCorpo(evento);
  if (corpoBruto === undefined) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Corpo da requisição ausente ou inválido.");
  }
  if (Buffer.byteLength(corpoBruto, "utf8") > TAMANHO_MAX_CORPO_COTACAO_BYTES) {
    return respostaErro(413, "PAYLOAD_MUITO_GRANDE", "Corpo da requisição excede o limite.");
  }

  let json: unknown;
  try {
    json = JSON.parse(corpoBruto);
  } catch {
    return respostaErro(400, "ENTRADA_INVALIDA", "Corpo da requisição não é um JSON válido.");
  }

  const entrada = entradaCotacaoPublicaSchema.safeParse(json);
  if (!entrada.success) {
    return respostaErro(400, "ENTRADA_INVALIDA", "Dados da cotação inválidos.", {
      campos: entrada.error.issues.map((problema) => problema.path.join(".")),
    });
  }
  const { casaId, checkin, checkout, hospedes } = entrada.data;

  const status = await obterStatusCasa(casaId);
  if (status !== "ATIVA") {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  // E4 (UC-P03): casa ativa sem preços configurados é, para o visitante, o mesmo
  // 404 de casa inexistente — não há cotação possível de qualquer forma.
  const configPrecos = await obterConfigPrecos(casaId);
  if (configPrecos === undefined) {
    return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
  }

  const agora = new Date();
  const configGeral = await obterConfigGeral();
  const resultado = calcularCotacao(configPrecos, {
    checkin,
    checkout,
    hospedes,
    hoje: hojeEmSaoPaulo(agora),
    configGeral,
    // RN5 (UC-P03): a cotação pública nunca tem desconto manual.
  });

  if (ehErroCotacao(resultado)) {
    return respostaErro(422, resultado.erro, resultado.mensagem, resultado.detalhes);
  }

  const ocupacoes = await consultarOcupacoes(casaId, checkin, checkout);
  const ocupadas = noitesOcupadasEm(paraOcupacoesNoite(ocupacoes), agora);
  const disponibilidade = verificarDisponibilidade(ocupadas, checkin, checkout);

  return respostaJson(200, {
    ...resultado,
    disponivel: disponibilidade.disponivel,
    noitesIndisponiveis: disponibilidade.disponivel ? [] : disponibilidade.noitesIndisponiveis,
    estimativa: true,
    avisoEstimativa: "Valor estimado. O valor final é confirmado pelo proprietário.",
  });
}

/**
 * `GET /api/config-publica` (UC-A13, RN14): só os campos públicos de `CONFIG/GERAL`.
 * Sem parâmetro, sem erro possível — sempre `200`, mesmo antes do admin configurar
 * nada (`obterConfigGeral` devolve os padrões documentados ou o vazio do tipo).
 */
async function respostaConfigPublica(): Promise<APIGatewayProxyStructuredResultV2> {
  const configGeral = await obterConfigGeral();
  const publica = projetarConfigGeralPublica(configGeral);
  const html = (chave: "privacidadeHtml" | "termosHtml" | "cancelamentoHtml", texto: string) =>
    texto.trim() === "" ? {} : { [chave]: renderizarMarkdownSeguro(texto) };
  return respostaJson(200, {
    ...publica,
    ...html("privacidadeHtml", publica.textoPrivacidade),
    ...html("termosHtml", publica.textoTermos),
    ...html("cancelamentoHtml", publica.textoCancelamento),
  }, {
    "cache-control": "public, max-age=300",
  });
}

/**
 * `GET /api/casas` (UC-P01): a vitrine. Só `ATIVA` (RN1), na ordem de RN2, com os
 * preços de todas lidos num único `BatchGetItem`.
 *
 * Casa sem preços, ou sem foto, é omitida em vez de derrubar a listagem inteira —
 * nenhuma das duas deveria ser possível para uma casa `ATIVA` (RN6; `PUT .../precos`
 * só aceita configuração válida), então omitir é a defesa contra dado corrompido, não
 * um caminho esperado.
 */
async function respostaListaCasas(): Promise<APIGatewayProxyStructuredResultV2> {
  const casas = ordenarCasasParaVitrine(await listarCasasAtivas());
  const precos = await obterConfigPrecosDeCasas(casas.map((casa) => casa.casaId));

  const itens = casas.flatMap((casa) => {
    const precosDaCasa = precos.get(casa.casaId);
    const resumo = precosDaCasa === undefined ? undefined : projetarCasaResumo(casa, precosDaCasa);
    return resumo === undefined ? [] : [resumo];
  });

  return respostaJson(200, { casas: itens }, { "cache-control": CACHE_VITRINE });
}

function casaNaoEncontrada(): APIGatewayProxyStructuredResultV2 {
  return respostaErro(404, "NAO_ENCONTRADO", "Casa não encontrada.");
}

/**
 * `GET /api/casas/{slug}` (UC-P01). Slug inexistente, `RASCUNHO` e `INATIVA` dão o
 * **mesmo** `404` (E1, E2): a resposta não pode revelar que uma casa fora do ar
 * existe. O slug é validado antes de qualquer leitura — um valor fora do formato nunca
 * existiu, e não vale uma ida ao banco.
 *
 * `descricao`, `regras` e `comoChegar` são Markdown no banco; viram HTML sanitizado
 * aqui, no servidor (`lib/markdown.ts`) — o navegador nunca recebe Markdown cru.
 */
async function respostaDetalheCasa(slug: string): Promise<APIGatewayProxyStructuredResultV2> {
  if (!ehSlugValido(slug)) return casaNaoEncontrada();

  const casa = await obterCasaPorSlug(slug);
  if (casa === undefined || casa.status !== "ATIVA") return casaNaoEncontrada();

  const [precos, configGeral] = await Promise.all([obterConfigPrecos(casa.casaId), obterConfigGeral()]);
  if (precos === undefined) return casaNaoEncontrada();

  const { regras } = casa;
  const { comoChegar } = casa.localizacao;
  const detalhe = projetarCasaDetalhe(casa, precos, configGeral, {
    descricaoHtml: renderizarMarkdownSeguro(casa.descricao),
    ...(regras && { regrasHtml: renderizarMarkdownSeguro(regras) }),
    ...(comoChegar && { comoChegarHtml: renderizarMarkdownSeguro(comoChegar) }),
  });
  if (detalhe === undefined) return casaNaoEncontrada();

  return respostaJson(200, detalhe, { "cache-control": CACHE_VITRINE });
}
