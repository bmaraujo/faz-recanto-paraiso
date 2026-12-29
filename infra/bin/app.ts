#!/usr/bin/env node
/**
 * Entrada do CDK: uma instância de cada stack por stage, com sufixo `-<stage>`.
 * docs/03-tecnico/12-infraestrutura-cdk.md#stages.
 *
 * `--context stage=` é obrigatório (`carregarConfig` lança se ausente) - decide em
 * qual ambiente o deploy acontece, e não deve ter um padrão que erre silenciosamente.
 *
 * `dados`, `auth`, `frontend` (só o bucket, por agora) e `backend` (só as
 * Lambdas `api-publica`/`api-admin`, por agora) existem até agora
 * (docs/06-planejamento/03-progresso-de-implementacao.md). `observabilidade`
 * nasce quando houver o que alarmar; a parte de CloudFront/ACM/domínio de
 * `frontend` nasce quando a pendência de domínio (8.1) for resolvida.
 *
 * **Pré-requisito de `backend`:** `npm run build -w backend` precisa ter
 * rodado antes — a Lambda empacota `backend/dist/handlers`, não recompila
 * nada (ver `lib/constructs/lambda-node.ts`).
 */
import * as cdk from "aws-cdk-lib";

import { REGIAO_DO_CERTIFICADO, REGIAO_FIXA, carregarConfig, sufixoStage } from "../config/index.js";
import { StackAuth } from "../lib/stack-auth.js";
import { StackBackend } from "../lib/stack-backend.js";
import { StackCertificado } from "../lib/stack-certificado.js";
import { StackCicd } from "../lib/stack-cicd.js";
import { StackCdn } from "../lib/stack-cdn.js";
import { StackDados } from "../lib/stack-dados.js";
import { StackDns } from "../lib/stack-dns.js";
import { StackFrontend } from "../lib/stack-frontend.js";

const app = new cdk.App();
const config = carregarConfig(app.node.tryGetContext("stage"));

// Conta 627010764306, decisão já tomada (docs/06-planejamento/02-pendencias-definir.md,
// item 8.3). Região **fixa** em sa-east-1 (ADR-011) - nenhuma stack aqui precisa de
// us-east-1 (essa exceção é só do certificado ACM do CloudFront, que não existe
// ainda). Deliberadamente NÃO lido de CDK_DEFAULT_REGION: o `cdk` CLI injeta essa
// variável a partir da região default do perfil AWS local, que pode ser
// `us-east-1` por configuração pessoal - e essa região nunca pode decidir isso
// neste projeto.
const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT ?? "627010764306",
  region: REGIAO_FIXA,
};

const dados = new StackDados(app, sufixoStage("RecantoParaisoDados", config.stage), { config, env });
const auth = new StackAuth(app, sufixoStage("RecantoParaisoAuth", config.stage), { config, env });
const frontend = new StackFrontend(app, sufixoStage("RecantoParaisoFrontend", config.stage), {
  config,
  env,
});
const backend = new StackBackend(app, sufixoStage("RecantoParaisoBackend", config.stage), {
  config,
  env,
  tabela: dados.tabela,
  userPool: auth.userPool,
  userPoolClient: auth.userPoolClient,
  bucket: frontend.bucket,
});
const cdn = new StackCdn(app, sufixoStage("RecantoParaisoCdn", config.stage), {
  config,
  env,
  bucket: frontend.bucket,
  apiPublicaUrl: backend.apiPublicaUrl,
  apiAdminUrl: backend.apiAdminUrl,
});

// Role do GitHub Actions (OIDC). Implantada À MÃO, fora do workflow de deploy: quem
// altera a role não pode ser a própria role (ver lib/stack-cicd.ts).
new StackCicd(app, sufixoStage("RecantoParaisoCicd", config.stage), {
  config,
  env,
  bucket: frontend.bucket,
  distribuicao: cdn.distribuicao,
});

// Zona DNS e certificado do domínio próprio. Implantados À MÃO, como a `cicd`: o workflow
// não precisa (nem tem permissão) para mexer neles.
if (config.dominio) {
  new StackDns(app, sufixoStage("RecantoParaisoDns", config.stage), {
    dominio: config.dominio,
    env,
    ...(config.certificadoArn && { distribuicao: cdn.distribuicao }),
  });
  if (config.zonaId) {
    new StackCertificado(app, sufixoStage("RecantoParaisoCertificado", config.stage), {
      dominio: config.dominio,
      zonaId: config.zonaId,
      env: { account: env.account, region: REGIAO_DO_CERTIFICADO },
    });
  }
}
