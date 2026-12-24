import type { ConfigStage } from "./tipos.js";

export const configProd: ConfigStage = {
  stage: "prod",
  pontoRecuperacaoContinua: true,
  protecaoContraExclusaoTabela: true,
  retemTabelaAoDestruirStack: true,
  retemBucketAoDestruirStack: true,
  retencaoLogDias: 14,
  // [DEFINIR] (docs/06-planejamento/02-pendencias-definir.md, item 8.1/8.2): sem
  // domínio nem distribuição CloudFront ainda. Placeholder óbvio de propósito —
  // atualizar antes do primeiro deploy real de prod, nunca silenciosamente.
  siteUrl: "https://dominio-nao-definido.exemplo.invalido",
  urlsLocaisDeLogin: [], // nunca localhost em produção
  // Sem reserva: a conta tem limite total de 10 execuções concorrentes e a AWS
  // exige 10 não reservadas, então reservar falha o deploy. O limite da conta
  // já é o teto de custo. Para reativar: aumentar a cota "Concurrent executions"
  // no Service Quotas e preencher { apiPublica: 5, apiAdmin: 2 } aqui.
  concorrenciaReservada: undefined,
};
