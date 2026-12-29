/**
 * Stack `dns` — a zona do domínio próprio no Route 53.
 * docs/03-tecnico/12-infraestrutura-cdk.md#stack-dns.
 *
 * Isolada porque o registrador (Registro.br) aponta para os servidores DESTA zona: recriá-la
 * troca os servidores e derruba o domínio. Por isso `RETAIN` e implantação à mão.
 *
 * Custo: recorrente, uma zona hospedada (aprovado pelo proprietário).
 */
import * as cdk from "aws-cdk-lib";
import type * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as alvos from "aws-cdk-lib/aws-route53-targets";
import type { Construct } from "constructs";

import { exigirRegiaoFixa } from "../config/index.js";

export interface PropsStackDns extends cdk.StackProps {
  readonly dominio: string;
  /** Só quando a distribuição já aceita o domínio: cria a raiz e o `www` apontando para ela. */
  readonly distribuicao?: cloudfront.IDistribution;
}

export class StackDns extends cdk.Stack {
  public readonly zona: route53.PublicHostedZone;

  constructor(scope: Construct, id: string, props: PropsStackDns) {
    super(scope, id, props);
    exigirRegiaoFixa(this.region);

    this.zona = new route53.PublicHostedZone(this, "Zona", { zoneName: props.dominio });
    this.zona.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);
    if (props.distribuicao) this.apontarParaOSite(props.distribuicao);

    new cdk.CfnOutput(this, "ServidoresDns", {
      value: cdk.Fn.join(",", this.zona.hostedZoneNameServers ?? []),
    });
  }
  private apontarParaOSite(distribuicao: cloudfront.IDistribution): void {
    const target = route53.RecordTarget.fromAlias(new alvos.CloudFrontTarget(distribuicao));
    const nomes = [
      { id: "Raiz", recordName: undefined },
      { id: "Www", recordName: "www" },
    ];
    for (const { id, recordName } of nomes) {
      const props = { zone: this.zona, target, ...(recordName && { recordName }) };
      new route53.ARecord(this, `${id}Ipv4`, props);
      new route53.AaaaRecord(this, `${id}Ipv6`, props);
    }
  }
}
