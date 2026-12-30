/**
 * Registro de procura (UC-A18): um item anônimo por pedido, reserva manual ou entrada na fila.
 * Sem `ttl` e sem dado pessoal, é o que mantém o histórico depois que o pedido expira. Entra na
 * MESMA transação de quem o originou.
 *
 * Nunca acrescente aqui nome, contato, valor ou um id que ligue o item à reserva.
 */
import type { TransactWriteCommandInput } from "@aws-sdk/lib-dynamodb";
import { ulid } from "ulid";

import { nomeTabela } from "./db";

export const PARTICAO_DE_PROCURA = "DEMANDA";

export interface Procura {
  casaId: string;
  checkin: string;
  checkout: string;
  tipo: "RESERVA" | "FILA";
  origem: "SITE" | "WHATSAPP" | "MANUAL";
  criadoEm: string;
}

export function registroDeProcura(procura: Procura): NonNullable<TransactWriteCommandInput["TransactItems"]>[number] {
  const { casaId, checkin, checkout, tipo, origem, criadoEm } = procura;
  return {
    Put: {
      TableName: nomeTabela(),
      // Campos listados um a um: um objeto maior passado por engano não leva nada junto.
      Item: { PK: PARTICAO_DE_PROCURA, SK: `${checkin}#${ulid()}`, casaId, checkin, checkout, tipo, origem, criadoEm },
    },
  };
}
