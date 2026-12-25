/**
 * Lista de bloqueios por casa (UC-A05) e a remoção. Remover pede confirmação que nomeia a casa e as
 * datas: é a mesma operação que devolve as noites ao site, então não pode ser um clique sem querer.
 */
import { formatarDataPtBr } from "@recanto/shared/datas";
import { useState } from "preact/hooks";

import type { ItemDeBloqueio } from "../../lib/admin/apiAdmin";
import { periodoPorExtenso, textoDeNoites } from "../../lib/admin/formularioBloqueio";

import { useAdmin } from "./contexto";
import { Erro } from "./Estados";

function ConfirmarRemocao({
  bloqueio,
  aoRemover,
  aoCancelar,
}: {
  bloqueio: ItemDeBloqueio;
  aoRemover: () => void;
  aoCancelar: () => void;
}) {
  const { cliente } = useAdmin();
  const [ocupado, definirOcupado] = useState(false);
  const [falha, definirFalha] = useState<unknown>(undefined);

  async function remover(): Promise<void> {
    if (ocupado) return;
    definirOcupado(true);
    definirFalha(undefined);
    try {
      await cliente.removerBloqueio(bloqueio.bloqueioId);
      aoRemover();
    } catch (erro) {
      definirFalha(erro);
      definirOcupado(false);
    }
  }

  return (
    <div class="confirmar-exclusao" role="group" aria-label="Confirmar remoção do bloqueio">
      <p>
        Remover o bloqueio de <strong>{bloqueio.casaNome}</strong> em{" "}
        <strong>{periodoPorExtenso(bloqueio.inicio, bloqueio.fim)}</strong>? As datas voltam a ficar disponíveis no
        site.
      </p>
      <div class="confirmar-exclusao__botoes">
        <button type="button" class="botao botao--perigo botao--pequeno" disabled={ocupado} onClick={() => void remover()}>
          {ocupado ? "Removendo…" : "Remover bloqueio"}
        </button>
        <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado} onClick={aoCancelar}>
          Cancelar
        </button>
      </div>
      <div aria-live="polite">{falha !== undefined && <Erro erro={falha} aoTentarNovamente={() => void remover()} />}</div>
    </div>
  );
}

function LinhaDoBloqueio({ bloqueio, aoRemover }: { bloqueio: ItemDeBloqueio; aoRemover: () => void }) {
  const [confirmando, definirConfirmando] = useState(false);
  const periodo = periodoPorExtenso(bloqueio.inicio, bloqueio.fim);

  return (
    <li class="bloqueio">
      <div class="bloqueio__resumo">
        <p class="bloqueio__periodo">
          <strong>{periodo}</strong> <span>{textoDeNoites(bloqueio.totalNoites)}</span>
        </p>
        <p class="bloqueio__motivo">{bloqueio.motivo}</p>
        <p class="admin-casa__atualizada">Criado em {formatarDataPtBr(bloqueio.criadoEm.slice(0, 10))}</p>
      </div>
      <button
        type="button"
        class="botao botao--contorno botao--pequeno"
        aria-expanded={confirmando}
        onClick={() => definirConfirmando(true)}
      >
        Remover<span class="visualmente-oculto"> bloqueio de {bloqueio.casaNome}, {periodo}</span>
      </button>
      {confirmando && (
        <ConfirmarRemocao bloqueio={bloqueio} aoRemover={aoRemover} aoCancelar={() => definirConfirmando(false)} />
      )}
    </li>
  );
}

/** Agrupa por casa, na ordem em que o servidor já mandou (por data de início). */
function agruparPorCasa(bloqueios: readonly ItemDeBloqueio[]): { casaId: string; casaNome: string; itens: ItemDeBloqueio[] }[] {
  const grupos = new Map<string, { casaId: string; casaNome: string; itens: ItemDeBloqueio[] }>();
  for (const bloqueio of bloqueios) {
    const grupo = grupos.get(bloqueio.casaId) ?? { casaId: bloqueio.casaId, casaNome: bloqueio.casaNome, itens: [] };
    grupo.itens.push(bloqueio);
    grupos.set(bloqueio.casaId, grupo);
  }
  return [...grupos.values()].sort((a, b) => a.casaNome.localeCompare(b.casaNome, "pt-BR"));
}

export function ListaDeBloqueios({
  bloqueios,
  aoRemover,
}: {
  bloqueios: readonly ItemDeBloqueio[];
  aoRemover: (bloqueioId: string) => void;
}) {
  if (bloqueios.length === 0) {
    return <p class="mensagem">Nenhum bloqueio nos próximos 13 meses. Use “Novo bloqueio” para reservar datas.</p>;
  }

  return (
    <div class="bloqueios">
      {agruparPorCasa(bloqueios).map((grupo) => (
        <section key={grupo.casaId} aria-labelledby={`bloqueios-${grupo.casaId}`}>
          <h2 id={`bloqueios-${grupo.casaId}`} class="bloqueios__casa">
            {grupo.casaNome}
          </h2>
          <ul class="bloqueios__lista">
            {grupo.itens.map((bloqueio) => (
              <LinhaDoBloqueio
                key={bloqueio.bloqueioId}
                bloqueio={bloqueio}
                aoRemover={() => aoRemover(bloqueio.bloqueioId)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
