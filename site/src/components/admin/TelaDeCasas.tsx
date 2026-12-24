/**
 * Lista de casas do backoffice (UC-A02): ver o estado de cada casa, criar, editar, ativar/desativar
 * e excluir. O que muda depois de uma ação é aplicado na própria lista (o resultado é conhecido),
 * sem recarregar e sem piscar a tela.
 */
import type { Casa, ResumoAdminDaCasa } from "@recanto/shared";
import { useState } from "preact/hooks";

import { formatarCapacidade } from "../../lib/formato";
import { formatarAtualizacao, pendenciasDaCasa, rotuloDoStatus } from "../../lib/admin/rotulos";
import { useRecurso } from "../../lib/useRecurso";

import { AcaoDeStatus } from "./AcaoDeStatus";
import { ConfirmarExclusao } from "./ConfirmarExclusao";
import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";
import { LinkAdmin } from "./LinkAdmin";

function CartaoDaCasa({
  casa,
  aoMudarStatus,
  aoExcluir,
}: {
  casa: ResumoAdminDaCasa;
  aoMudarStatus: (casa: Casa) => void;
  aoExcluir: () => void;
}) {
  const [confirmando, definirConfirmando] = useState(false);
  const pendencias = pendenciasDaCasa(casa);
  const temReservas = casa.reservasAtivas > 0;

  return (
    <li class="admin-casa">
      <div class="admin-casa__foto">
        {casa.fotoPrincipalUrl === undefined ? (
          <span class="admin-casa__sem-foto">Sem foto</span>
        ) : (
          // A foto é decorativa aqui: o nome da casa já está logo ao lado.
          <img src={casa.fotoPrincipalUrl} alt="" width="96" height="72" loading="lazy" decoding="async" />
        )}
      </div>
      <div class="admin-casa__corpo">
        <h2 class="admin-casa__nome">
          {casa.nome}
          {casa.destaque && <span class="admin-casa__destaque"> ★ Destaque</span>}
        </h2>
        <p class="admin-casa__fatos">
          <span class={`selo selo--${casa.status.toLowerCase()}`}>{rotuloDoStatus(casa.status)}</span>
          <span>{formatarCapacidade(casa.capacidadeMaxima)}</span>
          <span>{casa.totalFotos === 1 ? "1 foto" : `${String(casa.totalFotos)} fotos`}</span>
        </p>
        {pendencias.length > 0 && (
          <p class="admin-casa__pendencias">Para ativar: {pendencias.join(", ").toLowerCase()}.</p>
        )}
        {casa.status === "RASCUNHO" && casa.completa && <p class="admin-casa__pronta">Pronta para ativar.</p>}
        {casa.publicacaoPendente && <p class="admin-casa__nao-publicada">● Alterações não publicadas</p>}
        <p class="admin-casa__atualizada">Atualizada em {formatarAtualizacao(casa.atualizadoEm)}</p>

        <div class="admin-casa__acoes">
          <LinkAdmin para={`/admin/casas/${casa.casaId}`} classe="botao botao--contorno botao--pequeno">
            Editar<span class="visualmente-oculto"> {casa.nome}</span>
          </LinkAdmin>
          <AcaoDeStatus casaId={casa.casaId} status={casa.status} aoMudar={aoMudarStatus} />
          <button
            type="button"
            class="botao botao--contorno botao--pequeno"
            disabled={temReservas}
            aria-describedby={temReservas ? `sem-excluir-${casa.casaId}` : undefined}
            onClick={() => definirConfirmando(true)}
          >
            Excluir<span class="visualmente-oculto"> {casa.nome}</span>
          </button>
        </div>
        {temReservas && (
          <p class="admin-casa__atualizada" id={`sem-excluir-${casa.casaId}`}>
            Esta casa tem {casa.reservasAtivas === 1 ? "1 reserva ativa" : `${String(casa.reservasAtivas)} reservas ativas`}.
            Desative-a em vez de excluir.
          </p>
        )}
        {confirmando && (
          <ConfirmarExclusao
            casaId={casa.casaId}
            nome={casa.nome}
            aoExcluir={aoExcluir}
            aoCancelar={() => definirConfirmando(false)}
          />
        )}
      </div>
    </li>
  );
}

function ListaDeCasas({ inicial }: { inicial: ResumoAdminDaCasa[] }) {
  const [casas, definirCasas] = useState(inicial);

  // O servidor marca toda mudança de status como "não publicada" (RN12) e a data de atualização muda.
  const aplicarStatus = (atualizada: Casa): void =>
    definirCasas((lista) =>
      lista.map((casa) =>
        casa.casaId === atualizada.casaId
          ? {
              ...casa,
              status: atualizada.status,
              publicacaoPendente: atualizada.publicacaoPendente,
              atualizadoEm: atualizada.atualizadoEm,
            }
          : casa,
      ),
    );

  if (casas.length === 0) {
    return <p class="mensagem">Nenhuma casa cadastrada ainda. Use “Nova casa” para começar.</p>;
  }

  return (
    <ul class="admin-lista">
      {casas.map((casa) => (
        <CartaoDaCasa
          key={casa.casaId}
          casa={casa}
          aoMudarStatus={aplicarStatus}
          aoExcluir={() => definirCasas((lista) => lista.filter((outra) => outra.casaId !== casa.casaId))}
        />
      ))}
    </ul>
  );
}

export function TelaDeCasas() {
  const { cliente } = useAdmin();
  const { estado, tentarNovamente } = useRecurso(() => cliente.listarCasas(), [cliente]);

  return (
    <section aria-labelledby="titulo-casas">
      <div class="admin-titulo">
        <h1 id="titulo-casas">Casas</h1>
        <LinkAdmin para="/admin/casas/nova" classe="botao">
          Nova casa
        </LinkAdmin>
      </div>
      {estado.situacao === "carregando" && <Carregando />}
      {estado.situacao === "erro" && <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />}
      {estado.situacao === "ok" && <ListaDeCasas inicial={estado.dados} />}
    </section>
  );
}
