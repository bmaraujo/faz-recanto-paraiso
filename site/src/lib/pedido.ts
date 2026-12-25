/**
 * Regras do formulário de pedido (UC-P04, UC-P07, UC-P09), sem nada de interface.
 *
 * Valida com as MESMAS funções do servidor (`@recanto/shared/contato`), então a tela e a
 * API nunca discordam sobre o que é um nome ou um telefone. O servidor continua sendo
 * quem decide: isto só evita uma ida à API para um erro óbvio.
 */
import { normalizarEmail, normalizarNome, normalizarTelefone } from "@recanto/shared/contato";

import { ErroApi } from "./api";

export interface CamposDoPedido {
  nome: string;
  email: string;
  telefone: string;
  aceite: boolean;
}

export type ErrosDoPedido = Partial<Record<"nome" | "email" | "telefone" | "aceite", string>>;

export interface ContatoValido {
  nome: string;
  email: string;
  telefone: string;
}

/** Bem mais simples que o do servidor de propósito: só barra o que claramente não é um e-mail. */
const PADRAO_DE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_TAMANHO_MAXIMO = 150;

export function analisarPedido(
  campos: CamposDoPedido,
): { ok: true; contato: ContatoValido } | { ok: false; erros: ErrosDoPedido } {
  const erros: ErrosDoPedido = {};

  const nome = normalizarNome(campos.nome);
  if (nome === undefined) erros.nome = "Informe seu nome e sobrenome.";

  const email = normalizarEmail(campos.email);
  if (!PADRAO_DE_EMAIL.test(email) || email.length > EMAIL_TAMANHO_MAXIMO) erros.email = "Informe um e-mail válido.";

  const telefone = normalizarTelefone(campos.telefone);
  if (telefone === undefined) erros.telefone = "Informe o telefone com DDD, por exemplo (11) 99999-9999.";

  if (!campos.aceite) erros.aceite = "É preciso aceitar para continuar.";

  if (nome === undefined || telefone === undefined || Object.keys(erros).length > 0) return { ok: false, erros };
  return { ok: true, contato: { nome, email, telefone } };
}

export type RumoDoErro =
  /** As datas foram tomadas: atualizar o calendário e, se couber, oferecer a fila. */
  | { tipo: "DATAS_TOMADAS"; podeEntrarNaFila: boolean; mensagem: string }
  /** O servidor explicou o motivo e a mensagem serve para a tela. */
  | { tipo: "MENSAGEM"; mensagem: string }
  /** Rede, tempo esgotado ou erro do servidor: tentar de novo e, até lá, falar pelo WhatsApp. */
  | { tipo: "INDISPONIVEL"; mensagem: string };

const MENSAGEM_INDISPONIVEL = "Não conseguimos enviar agora. Tente novamente ou fale direto com o proprietário.";

/** Traduz o erro da API no que a tela faz. Nunca mostra texto técnico. */
export function rumoDoErro(erro: unknown): RumoDoErro {
  if (!(erro instanceof ErroApi) || erro.tipo !== "REGRA" || erro.corpo === undefined) {
    return { tipo: "INDISPONIVEL", mensagem: MENSAGEM_INDISPONIVEL };
  }
  const { erro: codigo, mensagem, detalhes } = erro.corpo;
  if (codigo === "DATAS_INDISPONIVEIS") {
    return { tipo: "DATAS_TOMADAS", podeEntrarNaFila: detalhes.podeEntrarNaFila === true, mensagem };
  }
  return { tipo: "MENSAGEM", mensagem };
}

/** "2026-10-03T12:00:00-03:00" → "03/10 às 12h00". O servidor sempre devolve o horário de São Paulo. */
export function formatarPrazo(instante: string): string {
  const [data = "", hora = ""] = instante.split("T");
  const [, mes = "", dia = ""] = data.split("-");
  const [horas = "", minutos = ""] = hora.split(":");
  return `${dia}/${mes} às ${horas}h${minutos}`;
}

/** Caminhos das páginas de acompanhamento. O token vai na querystring, como o contrato pede. */
export function caminhoDaReserva(reservaId: string, token: string): string {
  return `/reserva/?${new URLSearchParams({ id: reservaId, t: token }).toString()}`;
}

export function caminhoDaFila(esperaId: string, token: string): string {
  return `/fila/?${new URLSearchParams({ id: esperaId, t: token }).toString()}`;
}

/** Lê `?id=&t=` da página de acompanhamento; `undefined` se algum faltar ou vier vazio. */
export function lerIdentificacaoDaUrl(consulta: string): { id: string; token: string } | undefined {
  const parametros = new URLSearchParams(consulta);
  const id = parametros.get("id");
  const token = parametros.get("t");
  if (id === null || token === null || id === "" || token === "") return undefined;
  return { id, token };
}
