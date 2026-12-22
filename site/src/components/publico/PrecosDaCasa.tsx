import type { PrecosPublicos } from "@recanto/shared";

import { formatarDataPtBr, formatarMoeda } from "../../lib/formato";
import { listarDias } from "../../lib/rotulos";

/** Preços como informação, não como cotação: o simulador com as datas é outra entrega. */
export function PrecosDaCasa({ precos }: { precos: PrecosPublicos }) {
  const temFimDeSemana =
    precos.diasFimDeSemana.length > 0 && precos.diariaFimDeSemanaCentavos !== precos.diariaBaseCentavos;

  return (
    <section class="painel" aria-labelledby="titulo-precos">
      <h2 id="titulo-precos">Valores</h2>
      <table class="tabela-precos">
        <tbody>
          <tr>
            <th scope="row">Diária</th>
            <td>{formatarMoeda(precos.diariaBaseCentavos)}</td>
          </tr>
          {temFimDeSemana && (
            <tr>
              <th scope="row">Diária de {listarDias(precos.diasFimDeSemana)}</th>
              <td>{formatarMoeda(precos.diariaFimDeSemanaCentavos)}</td>
            </tr>
          )}
          {precos.periodosEspeciais.map((periodo) => (
            <tr key={`${periodo.nome}-${periodo.inicio}`}>
              <th scope="row">
                {periodo.nome} ({formatarDataPtBr(periodo.inicio)} a {formatarDataPtBr(periodo.fim)}
                {periodo.minNoites > 1 ? `, mín. ${periodo.minNoites} noites` : ""})
              </th>
              <td>{formatarMoeda(periodo.diariaCentavos)}</td>
            </tr>
          ))}
          {precos.taxaLimpezaCentavos > 0 && (
            <tr>
              <th scope="row">Taxa de limpeza</th>
              <td>{formatarMoeda(precos.taxaLimpezaCentavos)}</td>
            </tr>
          )}
        </tbody>
      </table>
      <p>
        Mínimo de {precos.minNoitesPadrao} {precos.minNoitesPadrao === 1 ? "noite" : "noites"}. A diária inclui até{" "}
        {precos.hospedesInclusos} {precos.hospedesInclusos === 1 ? "hóspede" : "hóspedes"}
        {precos.valorHospedeExtraPorNoiteCentavos > 0
          ? `; cada hóspede a mais custa ${formatarMoeda(precos.valorHospedeExtraPorNoiteCentavos)} por noite.`
          : "."}
      </p>
    </section>
  );
}
