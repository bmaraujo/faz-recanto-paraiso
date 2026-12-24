/**
 * "Reajustar em %" (UC-A04, A5): o aumento anual sem editar 12 valores à mão. Mostra cada diária
 * antes e depois e só altera a tela quando o admin confirma - e mesmo então não salva nada.
 */
import { formatarMoeda } from "@recanto/shared/formato";
import type { ConfigPrecos } from "@recanto/shared/precos";
import { useState } from "preact/hooks";

import { linhasDoReajuste, percentualParaPontosBase, reajusteCabe, reajustarDiarias } from "../../lib/admin/formularioPrecos";

import { CampoDeTexto } from "./CamposDoFormulario";

export function ReajusteDePrecos({ config, aoAplicar }: { config: ConfigPrecos | undefined; aoAplicar: (nova: ConfigPrecos) => void }) {
  const [aberto, definirAberto] = useState(false);
  const [texto, definirTexto] = useState("");

  const pontosBase = percentualParaPontosBase(texto);
  const linhas = pontosBase === undefined || config === undefined ? [] : linhasDoReajuste(config, pontosBase);
  const cabe = reajusteCabe(linhas);

  function fechar(): void {
    definirAberto(false);
    definirTexto("");
  }

  if (!aberto || config === undefined) {
    return (
      <button
        type="button"
        class="botao botao--contorno"
        disabled={config === undefined}
        title={config === undefined ? "Corrija os campos com erro para reajustar" : undefined}
        onClick={() => definirAberto(true)}
      >
        Reajustar em %
      </button>
    );
  }

  return (
    <section class="reajuste" aria-labelledby="titulo-reajuste">
      <h2 id="titulo-reajuste">Reajustar diárias</h2>
      <p class="campo__ajuda">Vale para a diária base, a de fim de semana, as temporadas e os feriados. Taxa de limpeza e hóspede extra não mudam.</p>
      <CampoDeTexto
        chave="reajuste"
        rotulo="Percentual"
        prefixo="%"
        modo="decimal"
        valor={texto}
        aoMudar={definirTexto}
        ajuda="Ex.: 10 para aumentar 10%, -5 para reduzir 5%. De -90 a 200."
        erro={texto !== "" && pontosBase === undefined ? "Informe um percentual válido, de -90 a 200." : undefined}
      />
      {linhas.length > 0 && (
        <table class="simulador-admin__tabela">
          <caption class="visualmente-oculto">Valores antes e depois do reajuste</caption>
          <thead>
            <tr>
              <th scope="col">Diária</th>
              <th scope="col">Antes</th>
              <th scope="col">Depois</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((linha, indice) => (
              <tr key={indice}>
                <th scope="row">{linha.rotulo}</th>
                <td>{formatarMoeda(linha.antesCentavos)}</td>
                <td>{formatarMoeda(linha.depoisCentavos)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {linhas.length > 0 && !cabe && <p class="mensagem mensagem--erro">Algum valor passaria de R$ 100.000,00 ou viraria zero. Use outro percentual.</p>}
      <div class="confirmar-exclusao__botoes">
        <button
          type="button"
          class="botao"
          disabled={pontosBase === undefined || !cabe}
          onClick={() => {
            if (pontosBase === undefined) return;
            aoAplicar(reajustarDiarias(config, pontosBase));
            fechar();
          }}
        >
          Aplicar na tela
        </button>
        <button type="button" class="botao botao--contorno" onClick={fechar}>
          Cancelar
        </button>
      </div>
      <p class="campo__ajuda">Nada é salvo ainda: confira a tela e use “Salvar preços”.</p>
    </section>
  );
}
