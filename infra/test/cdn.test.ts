/**
 * CloudFront (stack `cdn`): o que não pode regredir sem ninguém notar —
 * cache da API e da mídia, admin sem cache, OAC no bucket, nada de logs nem WAF.
 */
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import { sintetizar } from "./apoio.js";

describe.each(["dev", "prod"] as const)("stage %s", (stage) => {
  const { cdn, frontend } = sintetizar(stage);
  const template = Template.fromStack(cdn);
  const distribuicao = () => {
    const todas = template.findResources("AWS::CloudFront::Distribution");
    return Object.values(todas)[0]?.Properties.DistributionConfig as {
      CacheBehaviors: { PathPattern: string; CachePolicyId: unknown; AllowedMethods: string[] }[];
      DefaultCacheBehavior: Record<string, unknown>;
      CustomErrorResponses: Record<string, unknown>[];
      PriceClass: string;
      Logging?: unknown;
    };
  };

  it("cria exatamente uma distribuição, sem WAF, sem log e com borda na América do Sul", () => {
    template.resourceCountIs("AWS::CloudFront::Distribution", 1);
    template.resourceCountIs("AWS::WAFv2::WebACL", 0);
    expect(distribuicao().Logging).toBeUndefined();
    expect(distribuicao().PriceClass).toBe("PriceClass_All");
  });

  it("tem os comportamentos de API e mídia, com o admin antes do /api/* genérico", () => {
    const caminhos = distribuicao().CacheBehaviors.map((comportamento) => comportamento.PathPattern);
    expect(caminhos).toEqual(["/api/admin/*", "/api/*", "midia/*"]);
  });

  it("as rotas de API aceitam POST (cotação e solicitação) e todo o tráfego é HTTPS", () => {
    for (const comportamento of distribuicao().CacheBehaviors.slice(0, 2)) {
      expect(comportamento.AllowedMethods).toContain("POST");
    }
    const todos = [distribuicao().DefaultCacheBehavior, ...distribuicao().CacheBehaviors];
    for (const comportamento of todos) {
      expect(comportamento).toMatchObject({ ViewerProtocolPolicy: "redirect-to-https" });
    }
  });

  it("o backoffice nunca é cacheado (política CACHING_DISABLED, id gerenciado)", () => {
    const admin = distribuicao().CacheBehaviors.find((c) => c.PathPattern === "/api/admin/*");
    expect(admin?.CachePolicyId).toBe("4135ea2d-6df8-44a3-9df3-4b5a84be39ad");
  });

  it("a API pública obedece o Cache-Control da origem (TTL padrão 0) com teto de 1 hora", () => {
    template.hasResourceProperties("AWS::CloudFront::CachePolicy", {
      CachePolicyConfig: Match.objectLike({ DefaultTTL: 0, MinTTL: 0, MaxTTL: 3600 }),
    });
  });

  it("a mídia fica em cache por até 1 ano", () => {
    template.hasResourceProperties("AWS::CloudFront::CachePolicy", {
      CachePolicyConfig: Match.objectLike({ DefaultTTL: 31_536_000, MaxTTL: 31_536_000 }),
    });
  });

  it("não troca o corpo de erros (os 404/403 JSON da API não podem virar HTML)", () => {
    expect(distribuicao().CustomErrorResponses).toBeUndefined();
  });

  it("o bucket é lido por OAC e continua sem acesso público", () => {
    template.resourceCountIs("AWS::CloudFront::OriginAccessControl", 1);
    Template.fromStack(frontend).hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: Match.objectLike({ BlockPublicAcls: true, RestrictPublicBuckets: true }),
    });
  });

  it("as origens de API usam a Function URL sem OAC (OAC quebra POST)", () => {
    const origens = Object.values(template.findResources("AWS::CloudFront::Distribution"))[0]?.Properties
      .DistributionConfig.Origins as { OriginAccessControlId?: unknown; DomainName: unknown }[];
    const semOac = origens.filter((origem) => origem.OriginAccessControlId === undefined);
    expect(semOac).toHaveLength(2);
  });

  it("os cabeçalhos de segurança estão ligados", () => {
    template.hasResourceProperties("AWS::CloudFront::ResponseHeadersPolicy", {
      ResponseHeadersPolicyConfig: Match.objectLike({
        SecurityHeadersConfig: Match.objectLike({
          StrictTransportSecurity: Match.objectLike({ Override: true }),
          ContentTypeOptions: { Override: true },
          FrameOptions: { FrameOption: "DENY", Override: true },
        }),
      }),
    });
  });
});

describe("política do bucket para o CloudFront", () => {
  const { frontend } = sintetizar("dev");

  it("só o serviço CloudFront de distribuições desta conta lê o bucket", () => {
    const politicas = Object.values(Template.fromStack(frontend).findResources("AWS::S3::BucketPolicy"));
    const declaracoes = politicas.flatMap((politica) => politica.Properties.PolicyDocument.Statement as Record<string, unknown>[]);
    const doCloudFront = declaracoes.filter((d) => JSON.stringify(d.Principal) === '{"Service":"cloudfront.amazonaws.com"}');

    expect(doCloudFront.map((d) => d.Action).sort()).toEqual(["s3:GetObject", "s3:ListBucket"]);
    for (const declaracao of doCloudFront) {
      expect(JSON.stringify(declaracao.Condition)).toContain("distribution/*");
    }
  });
});

describe("CORS do bucket (upload de fotos direto ao S3, UC-A03)", () => {
  function regras(stage: "dev" | "prod") {
    const bucket = Object.values(Template.fromStack(sintetizar(stage).frontend).findResources("AWS::S3::Bucket"))[0];
    return (bucket?.Properties.CorsConfiguration?.CorsRules ?? []) as {
      AllowedMethods: string[];
      AllowedOrigins: string[];
    }[];
  }

  it("só POST, e só das origens do próprio site (nunca '*')", () => {
    for (const stage of ["dev", "prod"] as const) {
      const lista = regras(stage);
      expect(lista).toHaveLength(1);
      expect(lista[0]?.AllowedMethods).toEqual(["POST"]);
      expect(lista[0]?.AllowedOrigins).not.toContain("*");
    }
  });

  it("dev aceita o CloudFront e o servidor local; prod nunca aceita localhost", () => {
    expect(regras("dev")[0]?.AllowedOrigins).toEqual(["https://d250ftuju4nsqt.cloudfront.net", "http://localhost:4321"]);
    expect(JSON.stringify(regras("prod"))).not.toContain("localhost");
  });
});
