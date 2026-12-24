/**
 * A role de deploy do GitHub Actions é a fronteira de segurança do deploy num
 * repositório PÚBLICO. Estes testes travam as propriedades que, se afrouxadas,
 * deixariam terceiros chegarem à conta AWS (ver lib/stack-cicd.ts).
 */
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import { subDoEnvironment } from "../lib/stack-cicd.js";

import { sintetizar } from "./apoio.js";

const EMISSOR = "token.actions.githubusercontent.com";

interface Declaracao {
  Effect: string;
  Action: string | string[];
  Resource?: unknown;
  Principal?: { Federated?: unknown };
  Condition?: Record<string, Record<string, unknown>>;
  Sid?: string;
}

/** Garante "exatamente um" e devolve o elemento já tipado (o tsconfig proíbe índice sem checagem). */
function unico<T>(lista: T[]): T {
  expect(lista).toHaveLength(1);
  return lista[0] as T;
}

function lerRole(stage: "dev" | "prod") {
  const template = Template.fromStack(sintetizar(stage).cicd);
  const roles = Object.values(template.findResources("AWS::IAM::Role")) as Array<{
    Properties: {
      AssumeRolePolicyDocument: { Statement: Declaracao[] };
      MaxSessionDuration?: number;
      ManagedPolicyArns?: unknown[];
    };
  }>;
  const roleUnica = unico(roles);
  const politicas = Object.values(template.findResources("AWS::IAM::Policy")) as Array<{
    Properties: { PolicyDocument: { Statement: Declaracao[] } };
  }>;
  return {
    template,
    role: roleUnica.Properties,
    confianca: roleUnica.Properties.AssumeRolePolicyDocument.Statement,
    permissoes: unico(politicas).Properties.PolicyDocument.Statement,
  };
}

describe.each(["dev", "prod"] as const)("role de deploy do GitHub - stage %s", (stage) => {
  const { template, role, confianca, permissoes } = lerRole(stage);

  it("só um repositório e só o Environment deste stage conseguem assumir (sub exato, sem curinga)", () => {
    const declaracao = unico(confianca);

    expect(declaracao.Effect).toBe("Allow");
    expect(declaracao.Action).toBe("sts:AssumeRoleWithWebIdentity");

    // StringEquals, nunca StringLike: um `sub` com curinga deixaria qualquer repositório entrar.
    expect(Object.keys(declaracao.Condition ?? {})).toEqual(["StringEquals"]);
    expect(declaracao.Condition?.StringEquals).toEqual({
      [`${EMISSOR}:aud`]: "sts.amazonaws.com",
      // Formato IMUTÁVEL: o GitHub emite os ids numéricos do dono e do repositório (este
      // repositório usa `use_immutable_subject`). Se o repositório for apagado e recriado
      // com o mesmo nome, o id muda e a role deixa de confiar nele. Valor literal de
      // propósito: o teste não pode herdar um erro da constante.
      [`${EMISSOR}:sub`]: `repo:bmaraujo@8039621/faz-recanto-paraiso@1414627077:environment:${stage}`,
    });
    expect(subDoEnvironment(stage)).not.toContain("*");
    // O formato antigo (só nomes) NÃO é emitido por este repositório: aceitá-lo seria
    // confiar num nome que alguém pode recriar.
    expect(subDoEnvironment(stage)).not.toContain("repo:bmaraujo/faz-recanto-paraiso:");
  });

  it("o provedor OIDC é o existente na conta (importado, não criado)", () => {
    template.resourceCountIs("Custom::AWSCDKOpenIdConnectProvider", 0);
    template.resourceCountIs("AWS::IAM::OIDCProvider", 0);
    const federado = JSON.stringify(unico(confianca).Principal?.Federated);
    expect(federado).toContain(`oidc-provider/${EMISSOR}`);
  });

  it("credenciais de no máximo 1 hora e nenhuma política gerenciada (nada de AdministratorAccess)", () => {
    expect(role.MaxSessionDuration).toBe(3600);
    expect(role.ManagedPolicyArns ?? []).toEqual([]);
  });

  it("nenhuma permissão com Action ou Resource curinga", () => {
    for (const d of permissoes) {
      const acoes = ([] as string[]).concat(d.Action);
      for (const acao of acoes) expect(acao.includes("*")).toBe(false);
      expect(JSON.stringify(d.Resource)).not.toMatch(/"\*"/);
    }
  });

  it("assume apenas as roles de deploy e de publicação de arquivos do bootstrap do CDK", () => {
    const assumir = permissoes.find((d) => d.Sid === "AssumirRolesDoBootstrapDoCdk");
    expect(assumir?.Action).toBe("sts:AssumeRole");
    const alvos = (assumir?.Resource as unknown[]).map((r) => JSON.stringify(r));
    expect(alvos).toHaveLength(2);
    expect(alvos.join()).toContain("role/cdk-hnb659fds-deploy-role-");
    expect(alvos.join()).toContain("role/cdk-hnb659fds-file-publishing-role-");
  });

  it("lê as saídas só das stacks frontend, cdn e auth deste stage", () => {
    const ler = permissoes.find((d) => d.Sid === "LerSaidasDasStacks");
    expect(ler?.Action).toBe("cloudformation:DescribeStacks");
    const alvos = JSON.stringify(ler?.Resource);
    expect(alvos).toContain(`stack/RecantoParaisoFrontend-${stage}/*`);
    expect(alvos).toContain(`stack/RecantoParaisoCdn-${stage}/*`);
    expect(alvos).toContain(`stack/RecantoParaisoAuth-${stage}/*`);
  });

  it("nunca escreve nem apaga em midia/ (fotos das casas), mesmo que o script erre", () => {
    const negar = permissoes.find((d) => d.Sid === "NuncaTocarNaMidia");
    expect(negar?.Effect).toBe("Deny");
    expect(negar?.Action).toEqual(["s3:PutObject", "s3:DeleteObject"]);
    expect(JSON.stringify(negar?.Resource)).toContain("/midia/*");
  });

  it("só invalida o cache de UMA distribuição e não faz mais nada no CloudFront", () => {
    const invalidar = permissoes.find((d) => d.Sid === "InvalidarOCache");
    expect(invalidar?.Action).toBe("cloudfront:CreateInvalidation");
    expect(JSON.stringify(invalidar?.Resource)).toMatch(/distribution\//);
    const todas = permissoes.flatMap((d) => ([] as string[]).concat(d.Action));
    expect(todas.filter((a) => a.startsWith("cloudfront:"))).toEqual(["cloudfront:CreateInvalidation"]);
  });

  it("nenhuma ação de IAM, DynamoDB, Lambda ou Cognito direto: tudo isso passa pelo CloudFormation", () => {
    const todas = permissoes.flatMap((d) => ([] as string[]).concat(d.Action));
    expect(todas.filter((a) => /^(iam|dynamodb|lambda|cognito-idp|cloudformation:(Create|Update|Delete))/.test(a))).toEqual([]);
  });
});

describe("isolamento entre stages", () => {
  it("o sub de dev e o de prod são diferentes (dev não assume prod)", () => {
    expect(subDoEnvironment("dev")).not.toBe(subDoEnvironment("prod"));
  });
});
