/**
 * docs/03-tecnico/12-infraestrutura-cdk.md#testes-de-infraestrutura: "Nenhum NAT
 * Gateway, ALB, RDS, EC2, WAF ou Secrets Manager no template." A forma mais
 * eficaz de defender a meta de custo: falha o build, não a fatura.
 */
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, it } from "vitest";

import { carregarConfig } from "../config/index.js";
import { sintetizar } from "./apoio.js";

const TIPOS_PROIBIDOS = [
  "AWS::EC2::NatGateway",
  "AWS::EC2::Instance",
  "AWS::ElasticLoadBalancingV2::LoadBalancer",
  "AWS::RDS::DBInstance",
  "AWS::RDS::DBCluster",
  "AWS::WAFv2::WebACL",
  "AWS::SecretsManager::Secret",
];

describe.each(["dev", "prod"] as const)("stage %s", (stage) => {
  const { dados, auth, frontend, backend } = sintetizar(stage);

  it.each(TIPOS_PROIBIDOS)("não contém %s em nenhuma stack construída", (tipo) => {
    Template.fromStack(dados).resourceCountIs(tipo, 0);
    Template.fromStack(auth).resourceCountIs(tipo, 0);
    Template.fromStack(frontend).resourceCountIs(tipo, 0);
    Template.fromStack(backend).resourceCountIs(tipo, 0);
  });

  it("DynamoDB é PAY_PER_REQUEST (nunca provisionado)", () => {
    Template.fromStack(dados).hasResourceProperties("AWS::DynamoDB::Table", {
      BillingMode: "PAY_PER_REQUEST",
    });
  });

  // A conta atual tem limite de 10 execuções e a AWS proíbe reservar qualquer
  // uma (ver `ConcorrenciaReservada`): o teste segue o que a config declara.
  it("a concorrência reservada das Lambdas segue a config do stage", () => {
    const template = Template.fromStack(backend);
    const reserva = carregarConfig(stage).concorrenciaReservada;
    const esperado = (valor: number | undefined) =>
      valor === undefined
        ? { ReservedConcurrentExecutions: Match.absent() }
        : { ReservedConcurrentExecutions: valor };
    template.hasResourceProperties("AWS::Lambda::Function", {
      Handler: "api-publica.handler",
      ...esperado(reserva?.apiPublica),
    });
    template.hasResourceProperties("AWS::Lambda::Function", {
      Handler: "api-admin.handler",
      ...esperado(reserva?.apiAdmin),
    });
  });

  it("as Lambdas usam arm64 (Graviton, ~20% mais barato)", () => {
    Template.fromStack(backend).hasResourceProperties("AWS::Lambda::Function", {
      Architectures: ["arm64"],
    });
  });
});
