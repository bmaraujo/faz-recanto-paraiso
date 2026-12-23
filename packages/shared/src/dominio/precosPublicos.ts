/**
 * Reconstrói o `ConfigPrecos` a partir do que a API pública entrega, para o
 * navegador rodar a MESMA `calcularCotacao` do servidor (UC-P03).
 *
 * Isto NÃO dá ao cliente autoridade sobre o preço: o servidor sempre recalcula com a
 * configuração que ele lê do banco. A cotação local é só uma prévia instantânea.
 *
 * Sem dependências (nem `zod`): o site importa este arquivo direto.
 */
import type { PeriodoEspecialPublico, PrecosPublicos } from "./vitrine";
import type { ConfigPrecos, PeriodoPreco } from "./precos";

/** O `id` não vai para o público; aqui só precisa ser único dentro da lista. */
function paraPeriodoPreco(periodo: PeriodoEspecialPublico): PeriodoPreco {
  return {
    id: `${periodo.tipo}-${periodo.inicio}-${periodo.fim}`,
    nome: periodo.nome,
    inicio: periodo.inicio,
    fim: periodo.fim,
    diariaCentavos: periodo.diariaCentavos,
    minNoites: periodo.minNoites,
  };
}

export function configPrecosDePublicos(precos: PrecosPublicos, capacidadeMaxima: number): ConfigPrecos {
  const deTipo = (tipo: PeriodoEspecialPublico["tipo"]) =>
    precos.periodosEspeciais.filter((periodo) => periodo.tipo === tipo).map(paraPeriodoPreco);

  return {
    diariaBaseCentavos: precos.diariaBaseCentavos,
    diariaFimDeSemanaCentavos: precos.diariaFimDeSemanaCentavos,
    diasFimDeSemana: precos.diasFimDeSemana,
    feriados: deTipo("FERIADO"),
    temporadas: deTipo("TEMPORADA"),
    minNoitesPadrao: precos.minNoitesPadrao,
    maxNoites: precos.maxNoites,
    taxaLimpezaCentavos: precos.taxaLimpezaCentavos,
    hospedesInclusos: precos.hospedesInclusos,
    capacidadeMaxima,
    valorHospedeExtraPorNoiteCentavos: precos.valorHospedeExtraPorNoiteCentavos,
  };
}
