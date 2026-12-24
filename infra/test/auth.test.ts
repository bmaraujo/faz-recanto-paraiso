/**
 * O login do backoffice (UC-A01) só funciona se o Cognito aceitar a URL de retorno que a SPA usa.
 * Antes isto não era testado, e o `dev` ficou com `localhost` como única URL.
 */
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import { sintetizar } from "./apoio.js";

describe.each(["dev", "prod"] as const)("stack auth - stage %s", (stage) => {
  const template = Template.fromStack(sintetizar(stage).auth);

  it("só Authorization Code + PKCE: nada de fluxo implícito nem senha direta", () => {
    template.hasResourceProperties("AWS::Cognito::UserPoolClient", {
      AllowedOAuthFlows: ["code"],
      AllowedOAuthFlowsUserPoolClient: true,
      GenerateSecret: false, // sem segredo: SPA não guarda segredo; a proteção é o PKCE
    });
    const cliente = Object.values(template.findResources("AWS::Cognito::UserPoolClient"))[0] as {
      Properties: { ExplicitAuthFlows?: string[] };
    };
    // Sem ALLOW_USER_PASSWORD_AUTH / ALLOW_USER_SRP_AUTH: a senha só passa pela Hosted UI.
    expect(cliente.Properties.ExplicitAuthFlows ?? []).not.toContain("ALLOW_USER_PASSWORD_AUTH");
  });

  it("as URLs de retorno e de logout terminam no admin e nunca têm curinga", () => {
    const cliente = Object.values(template.findResources("AWS::Cognito::UserPoolClient"))[0] as {
      Properties: { CallbackURLs: string[]; LogoutURLs: string[] };
    };
    for (const url of cliente.Properties.CallbackURLs) {
      expect(url).toMatch(/\/admin\/callback$/);
      expect(url).not.toContain("*");
    }
    for (const url of cliente.Properties.LogoutURLs) {
      expect(url).toMatch(/\/admin$/);
      expect(url).not.toContain("*");
    }
  });

  it("não há URL com barra dupla (// no caminho): o Cognito compara texto exato", () => {
    const cliente = Object.values(template.findResources("AWS::Cognito::UserPoolClient"))[0] as {
      Properties: { CallbackURLs: string[]; LogoutURLs: string[] };
    };
    for (const url of [...cliente.Properties.CallbackURLs, ...cliente.Properties.LogoutURLs]) {
      expect(url.replace("://", "")).not.toContain("//");
    }
  });

  it("expõe o domínio da Hosted UI (a publicação grava o /admin/config.json com ele)", () => {
    template.hasOutput("DominioDoLogin", {
      Value: Match.stringLikeRegexp("auth\\.sa-east-1\\.amazoncognito\\.com$"),
    });
  });
});

describe("URLs de retorno por stage", () => {
  it("dev aceita o site publicado e o localhost (para desenvolver); prod só o site", () => {
    const urls = (stage: "dev" | "prod"): string[] => {
      const cliente = Object.values(Template.fromStack(sintetizar(stage).auth).findResources("AWS::Cognito::UserPoolClient"))[0] as {
        Properties: { CallbackURLs: string[] };
      };
      return cliente.Properties.CallbackURLs;
    };

    const dev = urls("dev");
    expect(dev.some((u) => u.startsWith("https://") && u.includes("cloudfront.net"))).toBe(true);
    expect(dev).toContain("http://localhost:4321/admin/callback");

    // `localhost` em produção deixaria um servidor local de qualquer pessoa receber o code do login.
    expect(urls("prod").some((u) => u.includes("localhost"))).toBe(false);
  });
});
