/**
 * Rótulos em pt-BR do que o `shared` guarda como código (comodidades, camas).
 * Ficam aqui, na camada de apresentação, como o `shared` pede.
 *
 * `satisfies Record<...>` faz o TypeScript recusar o build se alguém acrescentar
 * um código no `shared` e esquecer o rótulo.
 */
import type { ComodidadeCodigo, DiaDaSemana, TipoCama } from "@recanto/shared";

export const ROTULO_COMODIDADE = {
  WIFI: "Wi-Fi",
  PISCINA: "Piscina",
  CHURRASQUEIRA: "Churrasqueira",
  LAREIRA: "Lareira",
  AR_CONDICIONADO: "Ar-condicionado",
  VENTILADOR: "Ventilador",
  VENTILADOR_DE_TETO: "Ventilador de teto",
  COZINHA_COMPLETA: "Cozinha completa",
  MAQUINA_LAVAR: "Máquina de lavar",
  TV: "TV",
  ESTACIONAMENTO: "Estacionamento",
  ACEITA_PET: "Aceita animais",
  LAGO: "Lago",
  TRILHA: "Trilha",
  CAVALOS: "Cavalos",
  FOGAO_LENHA: "Fogão a lenha",
  VARANDA: "Varanda",
  ROUPA_DE_CAMA: "Roupa de cama",
  ACESSIVEL: "Acessível",
} as const satisfies Record<ComodidadeCodigo, string>;

const ROTULO_CAMA = {
  CASAL: { singular: "cama de casal", plural: "camas de casal" },
  SOLTEIRO: { singular: "cama de solteiro", plural: "camas de solteiro" },
  BELICHE: { singular: "beliche", plural: "beliches" },
  REDE: { singular: "rede", plural: "redes" },
} as const satisfies Record<TipoCama, { singular: string; plural: string }>;

export function rotuloComodidade(codigo: ComodidadeCodigo): string {
  return ROTULO_COMODIDADE[codigo];
}

/** "2 camas de casal", "1 rede". */
export function descreverCama(tipo: TipoCama, quantidade: number): string {
  const rotulo = ROTULO_CAMA[tipo];
  return `${quantidade} ${quantidade === 1 ? rotulo.singular : rotulo.plural}`;
}

/** "1 quarto", "3 quartos". */
export function contar(quantidade: number, singular: string, plural: string): string {
  return `${quantidade} ${quantidade === 1 ? singular : plural}`;
}

const ROTULO_DIA = {
  DOM: "domingo",
  SEG: "segunda",
  TER: "terça",
  QUA: "quarta",
  QUI: "quinta",
  SEX: "sexta",
  SAB: "sábado",
} as const satisfies Record<DiaDaSemana, string>;

/** ["SEX", "SAB"] → "sexta e sábado"; ["SEX", "SAB", "DOM"] → "sexta, sábado e domingo". */
export function listarDias(dias: readonly DiaDaSemana[]): string {
  const nomes = dias.map((dia) => ROTULO_DIA[dia]);
  if (nomes.length <= 1) return nomes.join("");
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1] as string}`;
}
