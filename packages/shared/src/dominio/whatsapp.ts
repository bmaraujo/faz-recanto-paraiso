/**
 * Contato direto por WhatsApp (UC-P07): a mensagem e o link `wa.me`.
 *
 * É só um link: nenhum script de terceiro (RN8), porque o widget oficial derrubaria o
 * Lighthouse. Fica no `shared` porque o site monta o link do botão e o servidor monta o
 * da reserva que acabou de criar, e as duas mensagens precisam ser iguais.
 *
 * A mensagem **nunca** leva o token de acesso (RN4): estas funções nem recebem um.
 */
import { type DataISO, formatarDataPtBr } from "./datas";

/** E3: mensagem longa demais é cortada ANTES do encode. */
export const TAMANHO_MAXIMO_MENSAGEM = 500;

/** E.164 tem de 8 a 15 dígitos no total (sem o `+`); o Brasil com DDD fica em 12 ou 13. */
const DIGITOS_MINIMO = 8;
const DIGITOS_MAXIMO = 15;

/** O que se mostra como "código" da reserva: os 8 últimos caracteres do ULID (a parte aleatória). */
const TAMANHO_DO_CODIGO = 8;

export function codigoDaReserva(reservaId: string): string {
  return reservaId.slice(-TAMANHO_DO_CODIGO).toUpperCase();
}

export interface DadosDaMensagemDeCasa {
  nomeDaCasa: string;
  checkin?: DataISO;
  checkout?: DataISO;
  hospedes?: number;
  /** Com a reserva criada, a mensagem termina com o código dela. */
  reservaId?: string;
}

export function mensagemDeCasa(dados: DadosDaMensagemDeCasa): string {
  const { nomeDaCasa, checkin, checkout, hospedes, reservaId } = dados;
  let mensagem: string;

  if (checkin !== undefined && checkout !== undefined) {
    const periodo = `${formatarDataPtBr(checkin)} a ${formatarDataPtBr(checkout)}`;
    if (reservaId !== undefined) {
      const pessoas = hospedes === undefined ? "" : `, para ${String(hospedes)} ${hospedes === 1 ? "pessoa" : "pessoas"}`;
      mensagem = `Olá! Tenho interesse na ${nomeDaCasa} de ${periodo}${pessoas}. Código: ${codigoDaReserva(reservaId)}`;
    } else {
      mensagem = `Olá! Tenho interesse na ${nomeDaCasa} de ${periodo}. Está disponível?`;
    }
  } else {
    mensagem = `Olá! Tenho interesse na ${nomeDaCasa}. Poderia me passar mais informações?`;
  }
  return mensagem.slice(0, TAMANHO_MAXIMO_MENSAGEM);
}

/**
 * O link `wa.me` ou `undefined` se não há número usável (A4: sem número, o botão
 * simplesmente não existe). O número é guardado em E.164 e vai para a URL só com
 * dígitos (RN1).
 */
export function montarUrlWhatsApp(numero: string | undefined, mensagem: string): string | undefined {
  const digitos = (numero ?? "").replace(/\D/g, "");
  if (digitos.length < DIGITOS_MINIMO || digitos.length > DIGITOS_MAXIMO) return undefined;
  return `https://wa.me/${digitos}?text=${encodeURIComponent(mensagem.slice(0, TAMANHO_MAXIMO_MENSAGEM))}`;
}
