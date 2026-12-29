import type { ConfigStage } from "./tipos.js";

export const configProd: ConfigStage = {
  stage: "prod",
  pontoRecuperacaoContinua: true,
  protecaoContraExclusaoTabela: true,
  retemTabelaAoDestruirStack: true,
  retemBucketAoDestruirStack: true,
  retencaoLogDias: 14,
  // URL da distribuição CloudFront do prod (saída `UrlDoSite` da stack cdn), enquanto o domínio
  // próprio não é definido (pendências 8.1/8.2). Se a distribuição for recriada ou ganhar
  // domínio, este valor precisa acompanhar (o login do admin passa a falhar).
  siteUrl: "https://d4noguvaf1otd.cloudfront.net",
  urlsLocaisDeLogin: [], // nunca localhost em produção
  // Sem reserva: a conta tem limite total de 10 execuções concorrentes e a AWS
  // exige 10 não reservadas, então reservar falha o deploy. O limite da conta
  // já é o teto de custo. Para reativar: aumentar a cota "Concurrent executions"
  // no Service Quotas e preencher { apiPublica: 5, apiAdmin: 2 } aqui.
  concorrenciaReservada: undefined,
};
