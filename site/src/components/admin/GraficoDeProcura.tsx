/**
 * Noites pedidas por mês de estadia (UC-A18). SVG próprio, sem biblioteca: uma série, uma cor.
 * Cada barra diz o valor ao passar o mouse, e a tabela traz os mesmos números para leitor de tela.
 */
import type { ResumoDaProcura } from "@recanto/shared";

const LARGURA_DA_BARRA = 24;
const ESPACO = 8;
const ALTURA = 140;
const RODAPE = 34;
const TOPO = 18;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function rotuloDoMes(mes: string): string {
  return `${MESES[Number(mes.slice(5, 7)) - 1] ?? mes}/${mes.slice(2, 4)}`;
}

const noitesEm = (n: number): string => (n === 1 ? "1 noite pedida" : `${String(n)} noites pedidas`);

export function GraficoDeProcura({ porMes }: { porMes: ResumoDaProcura["porMes"] }) {
  const maior = Math.max(1, ...porMes.map((m) => m.noites));
  const largura = porMes.length * (LARGURA_DA_BARRA + ESPACO);
  const base = TOPO + ALTURA;

  return (
    <>
      <div class="painel-grafico">
        <svg width={largura} height={base + RODAPE} viewBox={`0 0 ${String(largura)} ${String(base + RODAPE)}`} aria-hidden="true">
          <line x1="0" y1={base} x2={largura} y2={base} class="painel-grafico__eixo" />
          {porMes.map(({ mes, noites }, i) => {
            const x = i * (LARGURA_DA_BARRA + ESPACO) + ESPACO / 2;
            const altura = (noites / maior) * ALTURA;
            const raio = Math.min(4, altura);
            return (
              <g key={mes}>
                <title>{`${rotuloDoMes(mes)}: ${noitesEm(noites)}`}</title>
                {/* Alvo do mouse maior que a barra, inclusive nos meses sem pedido. */}
                <rect x={x - ESPACO / 2} y={TOPO} width={LARGURA_DA_BARRA + ESPACO} height={ALTURA} fill="transparent" />
                {noites > 0 && (
                  <path
                    class="painel-grafico__barra"
                    d={`M${String(x)},${String(base)}v${String(-(altura - raio))}q0,${String(-raio)} ${String(raio)},${String(-raio)}h${String(LARGURA_DA_BARRA - 2 * raio)}q${String(raio)},0 ${String(raio)},${String(raio)}v${String(altura - raio)}z`}
                  />
                )}
                {/* Só o maior valor vai escrito; os outros estão no detalhe e na tabela. */}
                {noites === maior && (
                  <text x={x + LARGURA_DA_BARRA / 2} y={base - altura - 4} text-anchor="middle" class="painel-grafico__texto">
                    {noites}
                  </text>
                )}
                <text x={x + LARGURA_DA_BARRA / 2} y={base + 14} text-anchor="middle" class="painel-grafico__texto">
                  {MESES[Number(mes.slice(5, 7)) - 1]}
                </text>
                {(i === 0 || mes.endsWith("-01")) && (
                  <text x={x + LARGURA_DA_BARRA / 2} y={base + 28} text-anchor="middle" class="painel-grafico__texto">
                    {mes.slice(0, 4)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <details>
        <summary>Ver os números em tabela</summary>
        <table class="painel-tabela">
          <thead>
            <tr>
              <th scope="col">Mês da estadia</th>
              <th scope="col">Noites pedidas</th>
            </tr>
          </thead>
          <tbody>
            {porMes.map(({ mes, noites }) => (
              <tr key={mes}>
                <td>{rotuloDoMes(mes)}</td>
                <td>{noites}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
