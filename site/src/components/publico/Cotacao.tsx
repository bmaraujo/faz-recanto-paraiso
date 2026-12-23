/**
 * Simulador de preço (UC-P03). Mostra o detalhamento linha a linha. O valor é uma
 * ESTIMATIVA e o aviso fica colado ao total (RN8): o pagamento é fora do site.
 *
 * O valor nunca é trocado por um indicador de carregamento (só ganha um selo
 * discreto "confirmando") — um número que some a cada tecla irrita.
 */
import type { LinhaDetalhamento } from "@recanto/shared";

import { dataPorExtenso } from "../../lib/calendario";
import type { VisaoDaCotacao } from "../../lib/cotacao";
import { formatarMoeda } from "../../lib/formato";
import { formatarValorPorNoite } from "@recanto/shared/formato";

interface Props {
  visao: VisaoDaCotacao;
  checkin: string;
  checkout: string;
  hospedes: number;
}

const AVISO_DE_ESTIMATIVA =
  "Valor estimado. O valor final é confirmado pelo proprietário no contato. O pagamento é combinado direto com ele: este site não cobra nada.";

function rotuloDaLinha(linha: LinhaDetalhamento): string {
  if (linha.tipo !== "NOITE") return linha.rotulo;
  return linha.periodoNome === undefined ? linha.rotulo : `${linha.rotulo} · ${linha.periodoNome}`;
}

export function Cotacao({ visao, checkin, checkout, hospedes }: Props) {
  const { cotacao } = visao;

  return (
    <section class="cotacao" aria-label="Valor estimado da estadia">
      <p class="cotacao__resumo">
        {dataPorExtenso(checkin)} a {dataPorExtenso(checkout)} · {hospedes} {hospedes === 1 ? "hóspede" : "hóspedes"}
      </p>

      {visao.erro !== undefined && (
        <p class="mensagem mensagem--erro" role="alert">
          {visao.erro}
        </p>
      )}

      {visao.disponivel === false && (
        <p class="mensagem mensagem--erro" role="alert">
          Alguma data desse período não está disponível. O valor abaixo é só para você comparar.
        </p>
      )}

      {cotacao !== undefined && (
        <>
          <table class="tabela-precos">
            <tbody>
              {cotacao.detalhamento.map((linha, indice) => (
                <tr key={indice}>
                  <th scope="row">{rotuloDaLinha(linha)}</th>
                  <td>{formatarMoeda(linha.valorCentavos)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr class="cotacao__total">
                <th scope="row">Valor estimado</th>
                {/* Só o total é anunciado: reler a tabela inteira a cada atualização é ruído. */}
                <td aria-live="polite">{formatarMoeda(cotacao.totalCentavos)}</td>
              </tr>
            </tfoot>
          </table>
          <p class="cotacao__por-noite">
            ({formatarValorPorNoite(cotacao.totalCentavos, cotacao.noites)} por noite)
            {visao.confirmando && <span class="cotacao__selo"> · confirmando…</span>}
          </p>
          {visao.naoConfirmada && <p class="cotacao__nota">Não conseguimos confirmar o valor agora.</p>}
          <p class="cotacao__estimativa">ⓘ {AVISO_DE_ESTIMATIVA}</p>
        </>
      )}
    </section>
  );
}
