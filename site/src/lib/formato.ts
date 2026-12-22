/**
 * Formatação de exibição. Dinheiro e datas vêm do `shared` (uma só implementação
 * para o site e o servidor); aqui ficam só os textos que são do site.
 */
import { formatarMoeda } from "@recanto/shared/formato";

export { formatarDataPtBr } from "@recanto/shared/datas";
export { formatarMoeda };

/** "A partir de R$ 350,00" (UC-P01, RN3). */
export function formatarAPartirDe(centavos: number): string {
  return `A partir de ${formatarMoeda(centavos)}`;
}

/** "Até 8 pessoas" / "1 pessoa". */
export function formatarCapacidade(capacidade: number): string {
  return capacidade === 1 ? "1 pessoa" : `Até ${capacidade} pessoas`;
}
