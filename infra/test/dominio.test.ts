/**
 * Domínio próprio: nada muda sem `certificadoArn`; com ele, aliases, redirecionamento do
 * `www` e registros DNS entram juntos.
 */
import * as cdk from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import { describe, expect, it } from "vitest";

import { codigoDaFuncaoDeRota } from "../lib/constructs/funcao-reescrita-de-rota.js";
import { StackCertificado } from "../lib/stack-certificado.js";
import { StackDns } from "../lib/stack-dns.js";

const DOMINIO = "exemplo.com.br";
const env = { account: "111111111111", region: "sa-east-1" };

type Resposta = { uri?: string; statusCode?: number; headers?: { location: { value: string } } };
const handler = new Function(`${codigoDaFuncaoDeRota(DOMINIO)}; return handler;`)() as (e: unknown) => Resposta;
const chamar = (host: string, uri: string, querystring: object = {}): Resposta =>
  handler({ request: { uri, querystring, headers: { host: { value: host } } } });

describe("redirecionamento do www", () => {
  it("manda para a raiz preservando caminho e query", () => {
    const resposta = chamar(`www.${DOMINIO}`, "/casas/lago", {
      inicio: { value: "2027-01-10" },
      h: { value: "1", multiValue: [{ value: "1" }, { value: "2" }] },
    });
    expect(resposta.statusCode).toBe(301);
    expect(resposta.headers?.location.value).toBe(`https://${DOMINIO}/casas/lago?inicio=2027-01-10&h=1&h=2`);
  });

  it("não redireciona a raiz, e a reescrita continua valendo", () => {
    expect(chamar(DOMINIO, "/casas").uri).toBe("/casas/index.html");
  });

  it("recusa um domínio que quebraria o código da função", () => {
    expect(() => codigoDaFuncaoDeRota("a.com'; alert(1); '")).toThrow();
  });
});

describe("registros DNS", () => {
  it("sem distribuição, a zona fica sem registros", () => {
    const stack = new StackDns(new cdk.App(), "Dns", { dominio: DOMINIO, env });
    Template.fromStack(stack).resourceCountIs("AWS::Route53::RecordSet", 0);
  });

  it("com distribuição, cria A e AAAA para a raiz e o www", () => {
    const app = new cdk.App();
    const outra = new cdk.Stack(app, "Cdn", { env });
    const distribuicao = cloudfront.Distribution.fromDistributionAttributes(outra, "D", {
      distributionId: "ABC",
      domainName: "abc.cloudfront.net",
    });
    const stack = new StackDns(app, "Dns", { dominio: DOMINIO, distribuicao, env });
    Template.fromStack(stack).resourceCountIs("AWS::Route53::RecordSet", 4);
  });
});

describe("certificado", () => {
  it("cobre a raiz e o www, validado por DNS", () => {
    const stack = new StackCertificado(new cdk.App(), "Cert", {
      dominio: DOMINIO,
      zonaId: "Z123",
      env: { account: env.account, region: "us-east-1" },
    });
    Template.fromStack(stack).hasResourceProperties("AWS::CertificateManager::Certificate", {
      DomainName: DOMINIO,
      SubjectAlternativeNames: [`www.${DOMINIO}`],
      ValidationMethod: "DNS",
      DomainValidationOptions: Match.anyValue(),
    });
  });
});
