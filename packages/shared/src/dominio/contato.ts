/**
 * Dados de contato de quem pede uma reserva ou entra na fila (UC-P04, UC-P09).
 *
 * Mora no `shared` porque o formulário do navegador e o servidor precisam decidir igual:
 * o servidor é quem manda (nunca confia no navegador), mas a tela avisa antes de enviar.
 */

/** E.164 tem de 8 a 15 dígitos depois do `+` (ITU-T E.164). */
const MIN_DIGITOS = 8;
const MAX_DIGITOS = 15;

/** Código do Brasil: número nacional (DDD + número) sem ele tem 10 ou 11 dígitos. */
const CODIGO_BRASIL = "55";

/**
 * Normaliza um telefone digitado para E.164 (`+5511999999999`), ou `undefined` se não der
 * para ter certeza.
 *
 * - Com `+`: aceita o número como está (só dígitos), desde que caiba no E.164.
 * - Sem `+`, 10 ou 11 dígitos: é número brasileiro com DDD, ganha o `+55`.
 * - Sem `+`, começando em `55` com 12 ou 13 dígitos: já traz o código do Brasil.
 * - Qualquer outra coisa: recusa, em vez de adivinhar (um número errado é um hóspede perdido).
 */
export function normalizarTelefone(texto: string): string | undefined {
  const aparado = texto.trim();
  if (aparado === "") return undefined;

  const digitos = aparado.replace(/\D/g, "");
  const temMais = aparado.startsWith("+");

  let completo: string;
  if (temMais) {
    completo = digitos;
  } else if (digitos.length === 10 || digitos.length === 11) {
    completo = `${CODIGO_BRASIL}${digitos}`;
  } else if (digitos.startsWith(CODIGO_BRASIL) && (digitos.length === 12 || digitos.length === 13)) {
    completo = digitos;
  } else {
    return undefined;
  }

  if (completo.length < MIN_DIGITOS || completo.length > MAX_DIGITOS) return undefined;
  // O primeiro dígito de um número internacional nunca é 0.
  if (completo.startsWith("0")) return undefined;
  return `+${completo}`;
}

const MAX_DIGITOS_BR = 11;

/**
 * Máscara de telefone brasileiro enquanto a pessoa digita: `(11) 99999-9999` (celular) ou
 * `(11) 9999-9999` (fixo). Com `+` o número é internacional e fica como foi digitado.
 * Só formata; quem valida é `normalizarTelefone`.
 */
export function formatarTelefoneBr(texto: string): string {
  if (texto.trim().startsWith("+")) return texto;

  let digitos = texto.replace(/\D/g, "");
  // Número colado já com o código do Brasil (55 + DDD + número).
  if (digitos.length > MAX_DIGITOS_BR && digitos.startsWith(CODIGO_BRASIL)) digitos = digitos.slice(CODIGO_BRASIL.length);
  digitos = digitos.slice(0, MAX_DIGITOS_BR);

  if (digitos.length === 0) return "";
  const ddd = digitos.slice(0, 2);
  const resto = digitos.slice(2);
  if (digitos.length <= 2) return `(${ddd}`;
  // Com 11 dígitos o número tem 9 dígitos (5-4); até 10, 8 dígitos (4-4).
  const corte = digitos.length > 10 ? 5 : 4;
  const inicio = resto.slice(0, corte);
  const fim = resto.slice(corte);
  return fim === "" ? `(${ddd}) ${inicio}` : `(${ddd}) ${inicio}-${fim}`;
}

const PADRAO_DE_ENDERECO_NA_WEB = /(https?:|www\.|\w\.(com|net|org|br|io)\b)/i;

export const NOME_TAMANHO_MINIMO = 3;
export const NOME_TAMANHO_MAXIMO = 100;

/**
 * Nome de uma pessoa: de 3 a 100 caracteres, pelo menos duas palavras e sem endereço da
 * web (formulário público é alvo de spam com link). Devolve o nome com os espaços
 * ajustados, ou `undefined`.
 */
export function normalizarNome(texto: string): string | undefined {
  const nome = texto.trim().replace(/\s+/g, " ");
  if (nome.length < NOME_TAMANHO_MINIMO || nome.length > NOME_TAMANHO_MAXIMO) return undefined;
  if (nome.split(" ").length < 2) return undefined;
  if (PADRAO_DE_ENDERECO_NA_WEB.test(nome)) return undefined;
  return nome;
}

/** E-mail em minúsculas e sem espaços nas pontas: a forma que se guarda e que se conta (antiabuso). */
export function normalizarEmail(texto: string): string {
  return texto.trim().toLowerCase();
}
