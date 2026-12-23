/**
 * Ilha: lista de casas da vitrine (UC-P01). Usada na home (só as em destaque) e em
 * `/casas` (todas, com filtro por capacidade).
 */
import { useMemo, useState } from "preact/hooks";

import { listarCasas } from "../../lib/api";
import { useRecurso } from "../../lib/useRecurso";
import { escolherParaHome, filtrarPorCapacidade } from "../../lib/vitrine";
import { CardCasa } from "./CardCasa";
import { Carregando, Erro } from "./Estados";

interface Props {
  /** Home: mostra só as casas em destaque, se houver; senão, todas. */
  apenasDestaque?: boolean;
  /** `/casas`: mostra o filtro por capacidade. */
  comFiltro?: boolean;
}

export function ListaCasas({ apenasDestaque = false, comFiltro = false }: Props) {
  const { estado, tentarNovamente } = useRecurso(listarCasas, []);
  const [pessoas, definirPessoas] = useState(0);

  const casas = useMemo(() => {
    if (estado.situacao !== "ok") return [];
    const base = apenasDestaque ? escolherParaHome(estado.dados) : estado.dados;
    return filtrarPorCapacidade(base, pessoas);
  }, [estado, apenasDestaque, pessoas]);

  if (estado.situacao === "carregando") return <Carregando quantidade={3} />;
  if (estado.situacao === "erro") return <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />;

  const opcoesDePessoas = [...new Set(estado.dados.map((casa) => casa.capacidadeMaxima))].sort((a, b) => a - b);

  return (
    <div>
      {comFiltro && opcoesDePessoas.length > 1 && (
        <div class="filtro">
          <label for="filtro-pessoas">Quantas pessoas?</label>
          <select
            id="filtro-pessoas"
            value={pessoas}
            onChange={(evento) => definirPessoas(Number(evento.currentTarget.value))}
          >
            <option value={0}>Qualquer quantidade</option>
            {opcoesDePessoas.map((capacidade) => (
              <option key={capacidade} value={capacidade}>
                {capacidade === 1 ? "1 pessoa" : `${capacidade} pessoas ou mais`}
              </option>
            ))}
          </select>
        </div>
      )}

      {casas.length === 0 ? (
        <div class="mensagem" role="status">
          <p>
            {estado.dados.length === 0
              ? "Ainda não há casas disponíveis para mostrar. Volte em breve!"
              : "Nenhuma casa comporta tantas pessoas. Tente um número menor ou fale com a gente."}
          </p>
        </div>
      ) : (
        <ul class="grade">
          {casas.map((casa, indice) => (
            <li key={casa.casaId}>
              {/* Na home o LCP é a foto do hero; o card está abaixo da dobra e não pode disputar banda com ela. */}
              <CardCasa casa={casa} prioridade={indice === 0 && !apenasDestaque} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
