import * as cdk from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";

import { configDev } from "../config/dev.js";
import { configProd } from "../config/prod.js";
import { StackDns } from "../lib/stack-dns.js";

const env = { account: "111111111111", region: "sa-east-1" };

describe("stack dns", () => {
  const stack = new StackDns(new cdk.App(), "Dns", { dominio: "exemplo.com.br", env });
  const template = Template.fromStack(stack);

  it("cria uma única zona, retida se a stack for destruída", () => {
    template.resourceCountIs("AWS::Route53::HostedZone", 1);
    template.hasResource("AWS::Route53::HostedZone", {
      Properties: { Name: "exemplo.com.br." },
      DeletionPolicy: "Retain",
    });
  });

  it("só prod tem domínio próprio", () => {
    expect(configDev.dominio).toBeUndefined();
    expect(configProd.dominio).toBe("fazendarecantodoparaiso.com.br");
  });
});
