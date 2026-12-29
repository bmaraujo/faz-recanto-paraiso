/**
 * Stack `cdn` — a distribuição CloudFront na frente do site (S3), da mídia (S3) e das APIs.
 * docs/03-tecnico/12-infraestrutura-cdk.md#stack-frontend.
 *
 * Por que uma stack à parte do `frontend` (divergência do documento): a distribuição
 * precisa das Function URLs (`backend`), e o `backend` precisa do bucket (`frontend`).
 * Com a distribuição dentro do `frontend` haveria dependência circular.
 *
 * Domínio: o próprio (certificado + aliases) só quando a configuração tem `certificadoArn`;
 * sem ele, o padrão `*.cloudfront.net`.
 *
 * Custo: sem WAF, sem log da distribuição (privacidade e custo), sem recurso recorrente
 * além da própria distribuição, que fica na camada gratuita no volume esperado.
 */
import * as cdk from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

import type { ConfigStage } from "../config/index.js";
import { exigirRegiaoFixa } from "../config/index.js";
import { codigoDaFuncaoDeRota } from "./constructs/funcao-reescrita-de-rota.js";

export interface PropsStackCdn extends cdk.StackProps {
  readonly config: ConfigStage;
  readonly bucket: s3.IBucket;
  readonly apiPublicaUrl: lambda.FunctionUrl;
  readonly apiAdminUrl: lambda.FunctionUrl;
}

/** Nome do prefixo de mídia no bucket (fotos das casas, `backend` escreve só aqui). */
const PREFIXO_MIDIA = "midia/*";

/** Teto do cache das respostas da API: o servidor decide por `Cache-Control`, nunca passa disto. */
const TTL_MAXIMO_API = cdk.Duration.hours(1);

export class StackCdn extends cdk.Stack {
  public readonly distribuicao: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: PropsStackCdn) {
    super(scope, id, props);
    exigirRegiaoFixa(this.region);
    const { bucket, apiPublicaUrl, apiAdminUrl } = props;

    // O bucket entra como "importado" de propósito: assim o CDK não tenta editar a política
    // dele a partir da distribuição (referência circular entre as stacks). A permissão para
    // o CloudFront ler já está na política do bucket, em `stack-frontend.ts`.
    const bucketDoSite = s3.Bucket.fromBucketAttributes(this, "BucketDoSite", {
      bucketName: bucket.bucketName,
      bucketRegionalDomainName: bucket.bucketRegionalDomainName,
    });
    const origemS3 = origins.S3BucketOrigin.withOriginAccessControl(bucketDoSite);
    cdk.Annotations.of(this).acknowledgeWarning(
      "@aws-cdk/aws-cloudfront-origins:updateImportedBucketPolicyOac",
      "A política do bucket é gerenciada em stack-frontend.ts (evita dependência circular).",
    );

    // Function URL SEM OAC de propósito: OAC assina com SigV4 e quebra POST com corpo
    // (cotação, solicitação). A Function URL é `NONE`; a proteção é validar JWT na Lambda
    // (docs/03-tecnico/01-arquitetura.md, ADR-006). Não "corrigir" isto para OAC.
    const origemApiPublica = new origins.FunctionUrlOrigin(apiPublicaUrl);
    const origemApiAdmin = new origins.FunctionUrlOrigin(apiAdminUrl);

    // Respeita o `Cache-Control` que a API manda (ela define 300 s no detalhe da casa e
    // nada nas cotações/POST). Sem cabeçalho = sem cache (TTL padrão 0).
    const cacheDaApi = new cloudfront.CachePolicy(this, "CacheDaApi", {
      comment: "API publica: obedece o Cache-Control da origem",
      defaultTtl: cdk.Duration.seconds(0),
      minTtl: cdk.Duration.seconds(0),
      maxTtl: TTL_MAXIMO_API,
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.all(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      enableAcceptEncodingGzip: true,
      enableAcceptEncodingBrotli: true,
    });

    // Tudo do visitante, menos o `Host` (a Function URL exige o próprio host). Inclui
    // `Authorization` e `Content-Type`, que a API do backoffice precisa.
    const requisicaoParaApi = cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER;

    const respostaSegura = new cloudfront.ResponseHeadersPolicy(this, "CabecalhosDeSeguranca", {
      securityHeadersBehavior: {
        strictTransportSecurity: {
          // Prazo curto e sem `includeSubdomains` até o domínio próprio estar definido;
          // depois, subir para 2 anos + subdomínios.
          accessControlMaxAge: cdk.Duration.days(180),
          includeSubdomains: false,
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
      },
      customHeadersBehavior: {
        customHeaders: [
          {
            header: "Permissions-Policy",
            value: "geolocation=(), camera=(), microphone=(), payment=()",
            override: true,
          },
        ],
      },
    });

    const { dominio, certificadoArn } = props.config;
    const dominioProprio = dominio && certificadoArn ? { dominio, certificadoArn } : undefined;

    const funcaoDeRota = new cloudfront.Function(this, "ReescritaDeRota", {
      code: cloudfront.FunctionCode.fromInline(codigoDaFuncaoDeRota(dominioProprio?.dominio)),
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      comment: "Reescreve /casas/<slug> para o shell e pastas para index.html",
    });

    const comportamentoApi = (origem: cloudfront.IOrigin): cloudfront.BehaviorOptions => ({
      origin: origem,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: cacheDaApi,
      originRequestPolicy: requisicaoParaApi,
      responseHeadersPolicy: respostaSegura,
      compress: true,
    });

    this.distribuicao = new cloudfront.Distribution(this, "Distribuicao", {
      comment: `Recanto Paraiso (${props.config.stage})`,
      defaultRootObject: "index.html",
      ...(dominioProprio && {
        domainNames: [dominioProprio.dominio, `www.${dominioProprio.dominio}`],
        certificate: acm.Certificate.fromCertificateArn(this, "Certificado", dominioProprio.certificadoArn),
        minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      }),
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      // O público é brasileiro; só a classe "todas" inclui borda na América do Sul
      // (doc de infra). Com o tráfego previsto, a diferença de custo é ~zero.
      priceClass: cloudfront.PriceClass.PRICE_CLASS_ALL,
      enableLogging: false,
      defaultBehavior: {
        origin: origemS3,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: respostaSegura,
        compress: true,
        functionAssociations: [
          { function: funcaoDeRota, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST },
        ],
      },
      additionalBehaviors: {
        // Mais específico primeiro: o admin vence o `/api/*`.
        "/api/admin/*": {
          ...comportamentoApi(origemApiAdmin),
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        },
        "/api/*": comportamentoApi(origemApiPublica),
        // Fotos: o nome muda quando a foto muda, então cache longo é seguro.
        [PREFIXO_MIDIA]: {
          origin: origemS3,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: new cloudfront.CachePolicy(this, "CacheDaMidia", {
            comment: "Midia das casas: 1 ano",
            defaultTtl: cdk.Duration.days(365),
            minTtl: cdk.Duration.days(1),
            maxTtl: cdk.Duration.days(365),
            enableAcceptEncodingGzip: true,
            enableAcceptEncodingBrotli: true,
          }),
          responseHeadersPolicy: respostaSegura,
          compress: true,
        },
      },
      // Sem `errorResponses` de propósito: ele vale para a distribuição inteira e trocaria
      // também o corpo JSON dos 404/403 da API (`/api/*`) por HTML. Enquanto não houver uma
      // forma de trocar só o 404 do site, o S3 responde o próprio 404 (sem a página `/404.html`).
    });

    new cdk.CfnOutput(this, "UrlDoSite", { value: `https://${this.distribuicao.distributionDomainName}` });
    new cdk.CfnOutput(this, "IdDaDistribuicao", { value: this.distribuicao.distributionId });
    new cdk.CfnOutput(this, "NomeDoBucketDoSite", { value: bucket.bucketName });

  }
}
