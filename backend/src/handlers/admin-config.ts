/**
 * `GET`/`PUT /api/admin/config` (UC-A13). `api-admin.ts` autentica e roteia para cá.
 */
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import { avisosDaConfig, configGeralSchema, formatarInstanteIso, type ConfigGeralEditavel } from "@recanto/shared";

import type { ConfigGeral } from "../domain/configGeral";
import type { Identidade } from "../lib/auth";
import { obterConfigGeralVersionada, salvarConfigGeral } from "../lib/db";
import { lerCorpoJson, respostaErro, respostaJson } from "../lib/http";

/** Só os campos que a tela edita; os demais (FAQ, regras gerais) ficam como estão no banco. */
function editaveis(config: ConfigGeral): ConfigGeralEditavel {
  const campos: Partial<ConfigGeral> = { ...config };
  delete campos.textoRegrasGerais;
  delete campos.faq;
  return campos as ConfigGeralEditavel;
}

function resposta(config: ConfigGeral, versao: number, atualizadoEm?: string): APIGatewayProxyStructuredResultV2 {
  const campos = editaveis(config);
  return respostaJson(200, {
    config: campos,
    versao,
    avisos: avisosDaConfig(campos),
    ...(atualizadoEm === undefined ? {} : { atualizadoEm }),
  });
}

export async function obterConfigHandler(): Promise<APIGatewayProxyStructuredResultV2> {
  const atual = await obterConfigGeralVersionada();
  return resposta(atual.config, atual.versao, atual.atualizadoEm);
}

export async function salvarConfigHandler(
  evento: APIGatewayProxyEventV2,
  identidade: Identidade,
): Promise<APIGatewayProxyStructuredResultV2> {
  const corpo = lerCorpoJson(evento);
  if ("resposta" in corpo) return corpo.resposta;

  const validado = configGeralSchema.safeParse(corpo.dados);
  if (!validado.success) {
    return respostaErro(422, "CONFIGURACAO_INVALIDA", "Confira os campos destacados.", {
      erros: validado.error.issues.map((i) => ({ campo: i.path.map(String).join("."), mensagem: i.message })),
    });
  }

  const { versao, ...novos } = validado.data;
  const atual = await obterConfigGeralVersionada();
  const config: ConfigGeral = { ...atual.config, ...novos };
  const agoraIso = formatarInstanteIso(new Date());
  if (!(await salvarConfigGeral(config, versao, identidade.sub, agoraIso))) {
    return respostaErro(409, "CONFLITO_VERSAO", "A configuração foi alterada em outra aba. Recarregue a página.");
  }
  return resposta(config, versao + 1, agoraIso);
}
