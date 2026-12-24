/** Lista de casas do backoffice (UC-A02, GET /api/admin/casas). Somente leitura nesta etapa. */
import type { ResumoAdminDaCasa } from "@recanto/shared";

import { formatarCapacidade } from "../../lib/formato";
import { formatarAtualizacao, pendenciasDaCasa, rotuloDoStatus } from "../../lib/admin/rotulos";
import { useRecurso } from "../../lib/useRecurso";

import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";

function CartaoDaCasa({ casa }: { casa: ResumoAdminDaCasa }) {
  const pendencias = pendenciasDaCasa(casa);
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
        {casa.status === "RASCUNHO" && casa.completa && (
          <p class="admin-casa__pronta">Pronta para ativar.</p>
        )}
        <p class="admin-casa__atualizada">Atualizada em {formatarAtualizacao(casa.atualizadoEm)}</p>
      </div>
    </li>
  );
}

export function TelaDeCasas() {
  const { cliente } = useAdmin();
  const { estado, tentarNovamente } = useRecurso(() => cliente.listarCasas(), [cliente]);

  return (
    <section aria-labelledby="titulo-casas">
      <h1 id="titulo-casas">Casas</h1>
      {estado.situacao === "carregando" && <Carregando />}
      {estado.situacao === "erro" && <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />}
      {estado.situacao === "ok" && estado.dados.length === 0 && (
        <p class="mensagem">Nenhuma casa cadastrada ainda.</p>
      )}
      {estado.situacao === "ok" && estado.dados.length > 0 && (
        <ul class="admin-lista">
          {estado.dados.map((casa) => (
            <CartaoDaCasa key={casa.casaId} casa={casa} />
          ))}
        </ul>
      )}
    </section>
  );
}
