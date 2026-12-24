import * as cdk from "aws-cdk-lib";

import { carregarConfig, type Stage } from "../config/index.js";
import { StackAuth } from "../lib/stack-auth.js";
import { StackBackend } from "../lib/stack-backend.js";
import { StackCicd } from "../lib/stack-cicd.js";
import { StackCdn } from "../lib/stack-cdn.js";
import { StackDados } from "../lib/stack-dados.js";
import { StackFrontend } from "../lib/stack-frontend.js";

/**
 * Sintetiza as stacks construídas até agora, para um stage. Só para teste.
 *
 * `backend` empacota `backend/dist/handlers` (ver `lib/constructs/lambda-node.ts`)
 * — por isso `npm run build -w backend` precisa já ter rodado antes dos testes
 * deste pacote (o `pretest`/CI cuida disso; localmente, rode uma vez à mão).
 */
export function sintetizar(
  stage: Stage,
): {
  dados: StackDados;
  auth: StackAuth;
  frontend: StackFrontend;
  backend: StackBackend;
  cdn: StackCdn;
  cicd: StackCicd;
} {
  const app = new cdk.App();
  const config = carregarConfig(stage);
  const env = { account: "123456789012", region: "sa-east-1" };

  const dados = new StackDados(app, `TesteDados${stage}`, { config, env });
  const auth = new StackAuth(app, `TesteAuth${stage}`, { config, env });
  const frontend = new StackFrontend(app, `TesteFrontend${stage}`, { config, env });
  const backend = new StackBackend(app, `TesteBackend${stage}`, {
    config,
    env,
    tabela: dados.tabela,
    userPool: auth.userPool,
    userPoolClient: auth.userPoolClient,
    bucket: frontend.bucket,
  });

  const cdn = new StackCdn(app, `TesteCdn${stage}`, {
    config,
    env,
    bucket: frontend.bucket,
    apiPublicaUrl: backend.apiPublicaUrl,
    apiAdminUrl: backend.apiAdminUrl,
  });

  const cicd = new StackCicd(app, `TesteCicd${stage}`, {
    config,
    env,
    bucket: frontend.bucket,
    distribuicao: cdn.distribuicao,
  });

  return { dados, auth, frontend, backend, cdn, cicd };
}
