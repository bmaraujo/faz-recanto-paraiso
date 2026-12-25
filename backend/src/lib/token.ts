/**
 * Token de acesso a uma reserva ou entrada na fila (`/reserva/<id>?t=`, `/fila/<id>?t=`).
 *
 * 32 bytes aleatórios em base64url (43 caracteres). O servidor **guarda só o hash**: o
 * token volta uma única vez, na resposta da criação, e nunca é recuperável depois. Assim,
 * um vazamento do banco não entrega acesso às reservas.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const BYTES_DO_TOKEN = 32;

export function gerarToken(): string {
  return randomBytes(BYTES_DO_TOKEN).toString("base64url");
}

export function hashDoToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Compara em tempo constante: a resposta não revela quantos caracteres do hash batem. */
export function tokenConfere(token: string, hashGuardado: string): boolean {
  const esperado = Buffer.from(hashGuardado, "hex");
  const recebido = Buffer.from(hashDoToken(token), "hex");
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}

/** O contador antiabuso guarda o hash do e-mail, não o e-mail (LGPD: sem mais um lugar com dado pessoal). */
export function hashDoEmail(emailNormalizado: string): string {
  return createHash("sha256").update(emailNormalizado).digest("hex");
}
