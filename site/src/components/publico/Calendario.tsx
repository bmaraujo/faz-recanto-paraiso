/**
 * Calendário de disponibilidade (UC-P02). Só apresentação e teclado: toda regra
 * (o que é clicável, o que a seleção vira) mora em `lib/calendario.ts`, testada.
 *
 * Falha fecha: sem disponibilidade carregada nenhum dia é clicável (E1/E2).
 * Ocupado se distingue por hachura + tachado, não só por cor (acessibilidade).
 */
import { compararDatas, somarDias, somarMeses, type DataISO } from "@recanto/shared/datas";
import { useEffect, useRef, useState } from "preact/hooks";

import {
  dataPorExtenso,
  ehDiaDeSaida,
  estadoDoDia,
  gerarSemanas,
  nomeDoMes,
  podeClicar,
  primeiroDiaDoMes,
  rotuloDoDia,
  type AvisoDoCalendario,
  type ContextoDoCalendario,
  type Selecao,
} from "../../lib/calendario";

const CABECALHO_DA_SEMANA = [
  ["DOM", "domingo"],
  ["SEG", "segunda-feira"],
  ["TER", "terça-feira"],
  ["QUA", "quarta-feira"],
  ["QUI", "quinta-feira"],
  ["SEX", "sexta-feira"],
  ["SAB", "sábado"],
] as const;

const TEXTO_DO_AVISO: Record<AvisoDoCalendario, string> = {
  OCUPADO_NO_PERIODO: "Há datas ocupadas nesse período. Escolha outro intervalo.",
};

export interface LimitesDoCalendario {
  /** Primeiro dia do primeiro mês navegável. */
  primeiroMes: DataISO;
  /** Primeiro dia do último mês navegável. */
  ultimoMes: DataISO;
}

interface Props {
  /** Primeiro dia do mês exibido. */
  mes: DataISO;
  limites: LimitesDoCalendario;
  contexto: ContextoDoCalendario;
  selecao: Selecao;
  situacao: "carregando" | "erro" | "pronto";
  aviso: AvisoDoCalendario | undefined;
  aoMudarMes: (primeiroDiaDoMes: DataISO) => void;
  aoClicarNoDia: (data: DataISO) => void;
  aoLimpar: () => void;
  aoTentarNovamente: () => void;
}

function instrucao(selecao: Selecao): string {
  if (selecao.checkin === undefined) return "Escolha a data de entrada.";
  if (selecao.checkout === undefined) return `Entrada em ${dataPorExtenso(selecao.checkin)}. Escolha a data de saída.`;
  return `De ${dataPorExtenso(selecao.checkin)} a ${dataPorExtenso(selecao.checkout)}.`;
}

function classeDoDia(data: DataISO, selecao: Selecao, contexto: ContextoDoCalendario): string {
  const classes = ["dia"];
  const estado = estadoDoDia(data, contexto);
  if (estado === "OCUPADO") classes.push("dia--ocupado");
  if (estado === "RESERVADO") classes.push("dia--reservado");
  if (estado === "FORA_DA_JANELA") classes.push("dia--fora");
  if (ehDiaDeSaida(data, contexto)) classes.push("dia--saida");

  const { checkin, checkout } = selecao;
  if (data === checkin || data === checkout) classes.push("dia--selecionado");
  else if (checkin !== undefined && checkout !== undefined && compararDatas(data, checkin) > 0 && compararDatas(data, checkout) < 0) {
    classes.push("dia--no-intervalo");
  }
  return classes.join(" ");
}

export function Calendario(props: Props) {
  const { mes, limites, contexto, selecao, situacao, aviso } = props;
  const [foco, definirFoco] = useState<DataISO>(selecao.checkin ?? mes);
  const grade = useRef<HTMLTableElement>(null);
  const moverFoco = useRef(false);

  // O dia focado precisa existir no mês exibido; se o mês mudou por botão, volta ao 1º dia.
  const focoNoMes = foco.slice(0, 7) === mes.slice(0, 7) ? foco : mes;

  useEffect(() => {
    if (!moverFoco.current) return;
    moverFoco.current = false;
    grade.current?.querySelector<HTMLButtonElement>(`[data-data="${focoNoMes}"]`)?.focus();
  }, [focoNoMes]);

  const podeVoltar = compararDatas(mes, limites.primeiroMes) > 0;
  const podeAvancar = compararDatas(mes, limites.ultimoMes) < 0;

  function irParaMes(novoMes: DataISO): void {
    if (compararDatas(novoMes, limites.primeiroMes) < 0 || compararDatas(novoMes, limites.ultimoMes) > 0) return;
    props.aoMudarMes(novoMes);
  }

  function moverPara(destino: DataISO): void {
    if (compararDatas(primeiroDiaDoMes(destino), limites.primeiroMes) < 0) return;
    if (compararDatas(primeiroDiaDoMes(destino), limites.ultimoMes) > 0) return;
    moverFoco.current = true;
    definirFoco(destino);
    if (primeiroDiaDoMes(destino) !== mes) props.aoMudarMes(primeiroDiaDoMes(destino));
  }

  function aoTeclar(evento: KeyboardEvent): void {
    const passos: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const passo = passos[evento.key];
    if (passo !== undefined) {
      evento.preventDefault();
      moverPara(somarDias(focoNoMes, passo));
    } else if (evento.key === "PageDown" || evento.key === "PageUp") {
      evento.preventDefault();
      moverPara(somarMeses(focoNoMes, evento.key === "PageDown" ? 1 : -1));
    } else if (evento.key === "Escape") {
      props.aoLimpar();
    }
  }

  return (
    <section class="calendario" aria-label="Calendário de disponibilidade">
      <div class="calendario__topo">
        <button type="button" class="calendario__mes-botao" disabled={!podeVoltar} aria-label="Mês anterior" onClick={() => irParaMes(somarMeses(mes, -1))}>
          ‹
        </button>
        <h3 class="calendario__titulo" aria-live="polite">
          {nomeDoMes(mes)} de {mes.slice(0, 4)}
        </h3>
        <button type="button" class="calendario__mes-botao" disabled={!podeAvancar} aria-label="Próximo mês" onClick={() => irParaMes(somarMeses(mes, 1))}>
          ›
        </button>
      </div>

      <table class="calendario__grade" role="grid" ref={grade} aria-busy={situacao === "carregando"} onKeyDown={aoTeclar}>
        <thead>
          <tr>
            {CABECALHO_DA_SEMANA.map(([sigla, nome]) => (
              <th key={sigla} scope="col" abbr={nome}>
                {nome.slice(0, 3)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {gerarSemanas(mes).map((semana, indice) => (
            <tr key={indice}>
              {semana.map((data, coluna) =>
                data === null ? (
                  <td key={coluna} />
                ) : (
                  <td key={data} role="gridcell" aria-selected={data === selecao.checkin || data === selecao.checkout}>
                    <button
                      type="button"
                      data-data={data}
                      class={classeDoDia(data, selecao, contexto)}
                      tabIndex={data === focoNoMes ? 0 : -1}
                      aria-disabled={!podeClicar(data, selecao, contexto)}
                      aria-label={rotuloDoDia(data, estadoDoDia(data, contexto), data === selecao.checkin || data === selecao.checkout)}
                      onFocus={() => definirFoco(data)}
                      onClick={() => props.aoClicarNoDia(data)}
                    >
                      {Number(data.slice(8, 10))}
                    </button>
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <ul class="calendario__legenda" aria-hidden="true">
        <li><span class="dia-amostra" /> Disponível</li>
        <li><span class="dia-amostra dia-amostra--reservado" /> Reservado (aguardando confirmação)</li>
        <li><span class="dia-amostra dia-amostra--ocupado" /> Ocupado</li>
        <li><span class="dia-amostra dia-amostra--selecionado" /> Sua escolha</li>
      </ul>

      {situacao === "carregando" && (
        <p class="calendario__aviso" role="status">
          Carregando as datas disponíveis…
        </p>
      )}
      {situacao === "erro" && (
        <div class="mensagem mensagem--erro" role="alert">
          <p>Não conseguimos carregar as datas disponíveis.</p>
          <button type="button" class="botao" onClick={props.aoTentarNovamente}>
            Tentar novamente
          </button>
        </div>
      )}
      {aviso !== undefined && (
        <p class="calendario__aviso calendario__aviso--alerta" role="alert">
          {TEXTO_DO_AVISO[aviso]}
        </p>
      )}
      {situacao === "pronto" && (
        <p class="calendario__instrucao" aria-live="polite">
          {instrucao(selecao)}
        </p>
      )}
    </section>
  );
}
