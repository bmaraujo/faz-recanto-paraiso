import type { ConfigStage } from "./tipos.js";

export const configDev: ConfigStage = {
  stage: "dev",
  pontoRecuperacaoContinua: false,
  protecaoContraExclusaoTabela: false,
  retemTabelaAoDestruirStack: false,
  retemBucketAoDestruirStack: false,
  retencaoLogDias: 7,
  siteUrl: "http://localhost:4321",
  // Sem reserva: a conta tem limite total de 10 execuções concorrentes e a AWS
  // exige 10 não reservadas, então reservar falha o deploy. O limite da conta
  // já é o teto de custo. Para reativar: aumentar a cota "Concurrent executions"
  // no Service Quotas e preencher { apiPublica: 5, apiAdmin: 2 } aqui.
  concorrenciaReservada: undefined,
};
