/**
 * Role que o GitHub Actions assume (OIDC) para fazer o deploy de UM stage.
 *
 * O repositório é PÚBLICO, então esta role é a fronteira de segurança do deploy.
 * Decisões (docs/03-tecnico/12-infraestrutura-cdk.md#cicd):
 *
 * - **Sem chave AWS guardada no GitHub.** O GitHub prova a identidade do job e a AWS
 *   devolve credenciais de 1 hora.
 * - **Confiança por `sub` EXATO**, amarrado ao *Environment* do GitHub
 *   (`repo:<dono>@<id>/<repo>@<id>:environment:<stage>`). Nunca `StringLike`, nunca `*`: um
 *   `sub` frouxo deixa QUALQUER repositório do GitHub assumir a role. O Environment
 *   `prod` exige aprovação manual, então a aprovação vira parte da fronteira.
 * - **Uma role por stage.** A role de `dev` não consegue assumir a de `prod`.
 * - **Sem `AdministratorAccess`.** A role só pode (1) assumir as roles do bootstrap do
 *   CDK, (2) publicar o site (S3 + invalidação) e (3) ler as saídas das stacks.
 * - **Esta stack NÃO é implantada pelo workflow.** Quem altera a role não pode ser a
 *   própria role; ela é implantada à mão (`cdk deploy RecantoParaisoCicd-<stage>`).
 *
 * Limite honesto: quem consegue rodar código na pipeline consegue, pelo
 * `cdk deploy`, usar a role de execução do CloudFormation do bootstrap (que é
 * administradora). Por isso a defesa está em QUEM pode disparar o workflow (Environment
 * com aprovação, `main` protegida), e não só nas permissões abaixo.
 */
import * as cdk from "aws-cdk-lib";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

import { exigirRegiaoFixa, sufixoStage, type ConfigStage } from "../config/index.js";

/**
 * Identificador IMUTÁVEL do repositório autorizado: `<dono>@<id do dono>/<repo>@<id do repo>`.
 *
 * Este repositório usa o "subject imutável" do GitHub (`use_immutable_subject`), então o
 * `sub` do token traz os ids numéricos, e não só os nomes. Vantagem de segurança: se o
 * repositório for apagado e recriado com o mesmo nome (ou o dono renomeado e o nome antigo
 * reaproveitado por outra pessoa), o id muda e a role deixa de confiar nele.
 *
 * Como conferir: `gh api repos/<dono>/<repo>/actions/oidc/customization/sub`
 * (`sub_claim_prefix`). Se mudar de dono/repositório, a role para de funcionar (de propósito).
 */
export const REPOSITORIO_GITHUB = "bmaraujo@8039621/faz-recanto-paraiso@1414627077";

const EMISSOR_OIDC_GITHUB = "token.actions.githubusercontent.com";
const PUBLICO_ESPERADO = "sts.amazonaws.com";

/** Qualificador padrão do `cdk bootstrap` (CDKToolkit). Ver `cdk bootstrap` na conta. */
const QUALIFICADOR_BOOTSTRAP = "hnb659fds";

/** Prefixo (dentro do bucket) das fotos enviadas pelo admin: o deploy do site nunca toca nisso. */
const PREFIXO_MIDIA = "midia/*";

const DURACAO_MAXIMA_DA_SESSAO = cdk.Duration.hours(1);

/** O sub que o GitHub emite para um job que usa o Environment `<stage>`. */
export function subDoEnvironment(stage: ConfigStage["stage"]): string {
  return `repo:${REPOSITORIO_GITHUB}:environment:${stage}`;
}

export interface StackCicdProps extends cdk.StackProps {
  readonly config: ConfigStage;
  readonly bucket: s3.IBucket;
  readonly distribuicao: cloudfront.IDistribution;
}

export class StackCicd extends cdk.Stack {
  public readonly roleDeDeploy: iam.Role;

  constructor(scope: Construct, id: string, props: StackCicdProps) {
    super(scope, id, props);
    exigirRegiaoFixa(this.region);

    const { config, bucket, distribuicao } = props;
    const stage = config.stage;

    // O provedor OIDC do GitHub já existe na conta (a AWS permite UM por URL, e a
    // criação por aqui falharia). Ele só vira confiança quando uma role o referencia.
    const provedor = iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(
      this,
      "ProvedorGitHub",
      `arn:${this.partition}:iam::${this.account}:oidc-provider/${EMISSOR_OIDC_GITHUB}`,
    );

    this.roleDeDeploy = new iam.Role(this, "RoleDeDeploy", {
      roleName: sufixoStage("RecantoParaisoDeploy", stage),
      description: `Deploy do stage ${stage} pelo GitHub Actions (OIDC). Ver stack-cicd.ts.`,
      maxSessionDuration: DURACAO_MAXIMA_DA_SESSAO,
      assumedBy: new iam.WebIdentityPrincipal(provedor.openIdConnectProviderArn, {
        StringEquals: {
          [`${EMISSOR_OIDC_GITHUB}:aud`]: PUBLICO_ESPERADO,
          [`${EMISSOR_OIDC_GITHUB}:sub`]: subDoEnvironment(stage),
        },
      }),
    });

    this.permitirAssumirRolesDoBootstrap();
    this.permitirLerSaidasDasStacks(stage);
    this.permitirPublicarOSite(bucket, distribuicao);

    new cdk.CfnOutput(this, "ArnDaRoleDeDeploy", { value: this.roleDeDeploy.roleArn });
  }

  /** `cdk deploy` não cria nada direto: assume as roles do bootstrap, que fazem o trabalho. */
  private permitirAssumirRolesDoBootstrap(): void {
    const arnDaRole = (nome: string): string =>
      `arn:${this.partition}:iam::${this.account}:role/cdk-${QUALIFICADOR_BOOTSTRAP}-${nome}-role-${this.account}-${this.region}`;

    this.roleDeDeploy.addToPolicy(
      new iam.PolicyStatement({
        sid: "AssumirRolesDoBootstrapDoCdk",
        actions: ["sts:AssumeRole"],
        // Só estas duas: não há assets de Docker (image-publishing) nem `lookup` de contexto.
        resources: [arnDaRole("deploy"), arnDaRole("file-publishing")],
      }),
    );

    // O CLI confere a versão do bootstrap antes de implantar.
    this.roleDeDeploy.addToPolicy(
      new iam.PolicyStatement({
        sid: "LerVersaoDoBootstrap",
        actions: ["ssm:GetParameter"],
        resources: [
          `arn:${this.partition}:ssm:${this.region}:${this.account}:parameter/cdk-bootstrap/${QUALIFICADOR_BOOTSTRAP}/version`,
        ],
      }),
    );
  }

  /** `site/scripts/publicar.sh` lê o bucket, a distribuição e os dados do login nas saídas das stacks. */
  private permitirLerSaidasDasStacks(stage: ConfigStage["stage"]): void {
    const arnDaStack = (nome: string): string =>
      `arn:${this.partition}:cloudformation:${this.region}:${this.account}:stack/${sufixoStage(nome, stage)}/*`;

    this.roleDeDeploy.addToPolicy(
      new iam.PolicyStatement({
        sid: "LerSaidasDasStacks",
        actions: ["cloudformation:DescribeStacks"],
        resources: [arnDaStack("RecantoParaisoFrontend"), arnDaStack("RecantoParaisoCdn"), arnDaStack("RecantoParaisoAuth")],
      }),
    );
  }

  private permitirPublicarOSite(bucket: s3.IBucket, distribuicao: cloudfront.IDistribution): void {
    this.roleDeDeploy.addToPolicy(
      new iam.PolicyStatement({
        sid: "ListarOBucketDoSite",
        actions: ["s3:ListBucket"],
        resources: [bucket.bucketArn],
      }),
    );
    this.roleDeDeploy.addToPolicy(
      new iam.PolicyStatement({
        sid: "EscreverOSite",
        actions: ["s3:PutObject", "s3:DeleteObject"],
        resources: [bucket.arnForObjects("*")],
      }),
    );
    // Cinto e suspensório: o `sync --delete` já exclui `midia/`, mas um erro no script
    // não pode apagar as fotos das casas. O Deny vence qualquer Allow.
    this.roleDeDeploy.addToPolicy(
      new iam.PolicyStatement({
        sid: "NuncaTocarNaMidia",
        effect: iam.Effect.DENY,
        actions: ["s3:PutObject", "s3:DeleteObject"],
        resources: [bucket.arnForObjects(PREFIXO_MIDIA)],
      }),
    );
    this.roleDeDeploy.addToPolicy(
      new iam.PolicyStatement({
        sid: "InvalidarOCache",
        actions: ["cloudfront:CreateInvalidation"],
        resources: [
          `arn:${this.partition}:cloudfront::${this.account}:distribution/${distribuicao.distributionId}`,
        ],
      }),
    );
  }
}
