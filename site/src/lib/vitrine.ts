import type { CasaPublicaResumo } from "@recanto/shared";

/** As casas que atendem `pessoas` (0 = sem filtro). */
export function filtrarPorCapacidade(casas: CasaPublicaResumo[], pessoas: number): CasaPublicaResumo[] {
  return pessoas === 0 ? casas : casas.filter((casa) => casa.capacidadeMaxima >= pessoas);
}

/** Destaques, quando existem; se nenhuma casa é destaque, a vitrine não fica vazia. */
export function escolherParaHome(casas: CasaPublicaResumo[]): CasaPublicaResumo[] {
  const destaques = casas.filter((casa) => casa.destaque);
  return destaques.length > 0 ? destaques : casas;
}
