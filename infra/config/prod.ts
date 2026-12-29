import type { ConfigStage } from "./tipos.js";

const DOMINIO = "fazendarecantodoparaiso.com.br"; // registrado no Registro.br, DNS no Route 53

// Saída `ArnDoCertificado` da stack `certificado` (não é segredo). É o que liga o domínio
// ao site: aliases no CloudFront, registros no DNS e `siteUrl` (login do admin e CORS).
const CERTIFICADO_ARN = "arn:aws:acm:us-east-1:627010764306:certificate/727c012e-c80f-406b-95e8-4f2c95e2951b" as string | undefined;

export const configProd: ConfigStage = {
  stage: "prod",
  pontoRecuperacaoContinua: true,
  protecaoContraExclusaoTabela: true,
  retemTabelaAoDestruirStack: true,
  retemBucketAoDestruirStack: true,
  retencaoLogDias: 14,
  // Sem certificado, vale o endereço da distribuição CloudFront (saída `UrlDoSite` da stack cdn).
  siteUrl: CERTIFICADO_ARN ? `https://${DOMINIO}` : "https://d4noguvaf1otd.cloudfront.net",
  urlsLocaisDeLogin: [], // nunca localhost em produção
  dominio: DOMINIO,
  zonaId: "Z098939233B41G5CGXG51",
  certificadoArn: CERTIFICADO_ARN,
  // Sem reserva: a conta tem limite total de 10 execuções concorrentes e a AWS
  // exige 10 não reservadas, então reservar falha o deploy. O limite da conta
  // já é o teto de custo. Para reativar: aumentar a cota "Concurrent executions"
  // no Service Quotas e preencher { apiPublica: 5, apiAdmin: 2 } aqui.
  concorrenciaReservada: undefined,
};
