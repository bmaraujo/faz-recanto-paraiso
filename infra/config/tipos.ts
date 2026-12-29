/**
 * Configuração por stage — docs/03-tecnico/12-infraestrutura-cdk.md#stages.
 *
 * Só os campos que as stacks construídas até agora (`dados`, `auth`,
 * `frontend` — só o bucket, ainda sem CloudFront — e `backend`) precisam.
 * `siteUrl` aponta para `localhost` em `dev` porque a distribuição CloudFront
 * ainda não existe (só o bucket de `stack-frontend` nasceu até agora) — não há
 * domínio real para registrar como callback do Cognito. Trocar para a URL do
 * CloudFront quando essa distribuição nascer, e para o domínio `[DEFINIR]`
 * quando a pendência 8.1 for resolvida (docs/06-planejamento/02-pendencias-definir.md).
 */
export type Stage = "dev" | "prod";

/**
 * Teto de execuções concorrentes reservadas por Lambda — proteção de custo
 * contra tráfego anormal. A AWS exige que a conta sempre mantenha 10
 * execuções NÃO reservadas; contas novas vêm com limite total de 10, o que
 * torna qualquer reserva inválida (deploy falha com
 * "decreases account's UnreservedConcurrentExecution below its minimum").
 */
export interface ConcorrenciaReservada {
  readonly apiPublica: number;
  readonly apiAdmin: number;
}

export interface ConfigStage {
  readonly stage: Stage;
  readonly pontoRecuperacaoContinua: boolean;
  readonly protecaoContraExclusaoTabela: boolean;
  readonly retemTabelaAoDestruirStack: boolean;
  readonly retemBucketAoDestruirStack: boolean;
  readonly retencaoLogDias: number;
  readonly siteUrl: string;
  /** Domínio próprio, sem `www`. `undefined` = o stage usa só o endereço do CloudFront. */
  readonly dominio?: string;
  /** Id da zona do domínio no Route 53 (criada pela stack `dns`). Não é segredo. */
  readonly zonaId?: string;
  /**
   * ARN do certificado em `us-east-1` (saída da stack `certificado`). Enquanto `undefined`, o
   * domínio NÃO é ligado ao CloudFront: é o interruptor de todo o resto.
   */
  readonly certificadoArn?: string;
  /**
   * URLs EXTRAS aceitas como retorno do login (sem barra final). Só para desenvolver o backoffice
   * contra o Cognito do stage: `prod` deve ficar vazio, senão um servidor local de qualquer
   * pessoa poderia receber o `code` do login.
   */
  readonly urlsLocaisDeLogin: readonly string[];
  /**
   * `undefined` = sem reserva (o limite da conta já é o teto). Só preencha
   * depois de aumentar a cota "Concurrent executions" no Service Quotas.
   */
  readonly concorrenciaReservada?: ConcorrenciaReservada;
}

export function sufixoStage(nome: string, stage: Stage): string {
  return `${nome}-${stage}`;
}

/**
 * ADR-011: todos os dados em `sa-east-1`. Única exceção do projeto é o
 * certificado ACM do CloudFront, que nenhuma stack construída até agora usa.
 */
export const REGIAO_FIXA = "sa-east-1";

/** O CloudFront só aceita certificado emitido aqui. Vale apenas para a stack `certificado`. */
export const REGIAO_DO_CERTIFICADO = "us-east-1";

/**
 * Barreira contra a região default do perfil AWS local vazar para uma stack
 * (já aconteceu: `cdk` injeta `CDK_DEFAULT_REGION` a partir do perfil, que pode
 * não ser `sa-east-1`). Chame no construtor de toda stack, após `super()`.
 */
export function exigirRegiaoFixa(regiaoDaStack: string): void {
  if (regiaoDaStack !== REGIAO_FIXA) {
    throw new Error(
      `Região "${regiaoDaStack}" não é "${REGIAO_FIXA}" (ADR-011). ` +
        `Verifique se algo está lendo CDK_DEFAULT_REGION em vez do valor fixo.`,
    );
  }
}
