/**
 * Bloqueios de datas do backoffice (UC-A05): ver o que está bloqueado, criar e remover. Depois de
 * uma ação o resultado é conhecido, então é aplicado na própria lista (sem recarregar nem piscar).
 */
import type { ResumoAdminDaCasa } from "@recanto/shared";
import { compararDatas, formatarDataPtBr, hojeEmSaoPaulo } from "@recanto/shared/datas";
import { useState } from "preact/hooks";

import type { BloqueioCriado, ItemDeBloqueio } from "../../lib/admin/apiAdmin";
import { periodoPorExtenso, textoDeNoites } from "../../lib/admin/formularioBloqueio";
import { useRecurso } from "../../lib/useRecurso";

import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";
import { FormularioDeBloqueio } from "./FormularioDeBloqueio";
import { ListaDeBloqueios } from "./ListaDeBloqueios";

interface Carga {
  casas: ResumoAdminDaCasa[];
  bloqueios: ItemDeBloqueio[];
}

/** A lista mostra de hoje em diante; um bloqueio criado no passado (A5) só aparece no aviso. */
function paraItem(criado: BloqueioCriado, casaNome: string): ItemDeBloqueio {
  return {
    bloqueioId: criado.bloqueioId,
    casaId: criado.casaId,
    casaNome,
    inicio: criado.inicio,
    fim: criado.fim,
    totalNoites: criado.totalNoites,
    motivo: criado.motivo,
    criadoPor: criado.criadoPor,
    criadoEm: criado.criadoEm,
  };
}

const porInicio = (a: ItemDeBloqueio, b: ItemDeBloqueio): number =>
  compararDatas(a.inicio, b.inicio) || a.casaNome.localeCompare(b.casaNome, "pt-BR");

function ResumoDoQueFoiCriado({ criados, nomeDaCasa }: { criados: BloqueioCriado[]; nomeDaCasa: (casaId: string) => string }) {
  return (
    <div class="mensagem" role="status">
      {criados.map((criado) => (
        <div key={criado.bloqueioId}>
          <p>
            <strong>{nomeDaCasa(criado.casaId)}</strong> bloqueada em {periodoPorExtenso(criado.inicio, criado.fim)} (
            {textoDeNoites(criado.totalNoites)}).
          </p>
          {criado.noitesIgnoradas.length > 0 && (
            <p>
              Já estavam bloqueadas e foram mantidas: {criado.noitesIgnoradas.map(formatarDataPtBr).join(", ")}.
            </p>
          )}
          {criado.avisos.map((aviso) => (
            <p key={aviso.codigo}>{aviso.mensagem}</p>
          ))}
        </div>
      ))}
    </div>
  );
}

function ConteudoDeBloqueios({ inicial }: { inicial: Carga }) {
  const [bloqueios, definirBloqueios] = useState(inicial.bloqueios);
  const [criando, definirCriando] = useState(false);
  const [criados, definirCriados] = useState<BloqueioCriado[]>([]);
  const nomeDaCasa = (casaId: string): string => inicial.casas.find((casa) => casa.casaId === casaId)?.nome ?? "Casa";

  function aoCriar(novos: BloqueioCriado[]): void {
    const hoje = hojeEmSaoPaulo(new Date());
    definirCriados((anteriores) => [...anteriores, ...novos]);
    definirBloqueios((atuais) =>
      [...atuais, ...novos.filter((novo) => compararDatas(novo.fim, hoje) >= 0).map((novo) => paraItem(novo, nomeDaCasa(novo.casaId)))].sort(
        porInicio,
      ),
    );
  }

  return (
    <>
      {!criando && (
        <div class="admin-titulo__acao">
          <button
            type="button"
            class="botao"
            disabled={inicial.casas.length === 0}
            onClick={() => {
              definirCriados([]);
              definirCriando(true);
            }}
          >
            Novo bloqueio
          </button>
          {inicial.casas.length === 0 && <p class="campo__ajuda">Cadastre uma casa antes de bloquear datas.</p>}
        </div>
      )}
      {criando && (
        <FormularioDeBloqueio casas={inicial.casas} aoCriar={aoCriar} aoFechar={() => definirCriando(false)} />
      )}
      {criados.length > 0 && <ResumoDoQueFoiCriado criados={criados} nomeDaCasa={nomeDaCasa} />}
      <ListaDeBloqueios
        bloqueios={bloqueios}
        aoRemover={(bloqueioId) => definirBloqueios((atuais) => atuais.filter((b) => b.bloqueioId !== bloqueioId))}
      />
    </>
  );
}

export function TelaDeBloqueios() {
  const { cliente } = useAdmin();
  const { estado, tentarNovamente } = useRecurso(
    async (): Promise<Carga> => {
      const [casas, bloqueios] = await Promise.all([cliente.listarCasas(), cliente.listarBloqueios()]);
      return { casas, bloqueios };
    },
    [cliente],
  );

  return (
    <section aria-labelledby="titulo-bloqueios">
      <div class="admin-titulo">
        <h1 id="titulo-bloqueios">Bloqueios</h1>
      </div>
      <p class="campo__ajuda">Datas em que a casa não pode ser reservada (uso da família, manutenção, reforma…).</p>
      {estado.situacao === "carregando" && <Carregando />}
      {estado.situacao === "erro" && <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />}
      {estado.situacao === "ok" && <ConteudoDeBloqueios inicial={estado.dados} />}
    </section>
  );
}
