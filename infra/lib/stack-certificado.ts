/**
 * Stack `certificado` — certificado ACM do domínio próprio, para o CloudFront.
 * docs/03-tecnico/12-infraestrutura-cdk.md#stack-certificado, ADR-011.
 *
 * Única stack fora de `sa-east-1`. Implantada À MÃO: a role do workflow não tem acesso a
 * `us-east-1`, e o ARN é copiado para a configuração do stage (sem referência entre regiões,
 * que exigiria Lambdas auxiliares).
 *
 * A validação é por DNS: o deploy fica esperando até o domínio apontar para a zona.
 * Custo: certificado público do ACM usado no CloudFront é gratuito.
 */
import * as cdk from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as route53 from "aws-cdk-lib/aws-route53";
import type { Construct } from "constructs";

export interface PropsStackCertificado extends cdk.StackProps {
  readonly dominio: string;
  readonly zonaId: string;
}

export class StackCertificado extends cdk.Stack {
  constructor(scope: Construct, id: string, props: PropsStackCertificado) {
    super(scope, id, props);

    const zona = route53.HostedZone.fromHostedZoneAttributes(this, "Zona", {
      hostedZoneId: props.zonaId,
      zoneName: props.dominio,
    });
    const certificado = new acm.Certificate(this, "Certificado", {
      domainName: props.dominio,
      subjectAlternativeNames: [`www.${props.dominio}`],
      validation: acm.CertificateValidation.fromDns(zona),
    });

    new cdk.CfnOutput(this, "ArnDoCertificado", { value: certificado.certificateArn });
  }
}
