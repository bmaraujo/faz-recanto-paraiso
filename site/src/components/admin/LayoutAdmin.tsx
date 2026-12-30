import type { ComponentChildren } from "preact";

import { LinkAdmin } from "./LinkAdmin";
import { useAdmin } from "./contexto";

export function LayoutAdmin({ caminho, children }: { caminho: string; children: ComponentChildren }) {
  const { identidade, sair } = useAdmin();
  const emCasas = caminho === "/admin/casas" || caminho.startsWith("/admin/casas/");

  const emBloqueios = caminho === "/admin/bloqueios";
  const emReservas = caminho === "/admin/reservas";
  const emFila = caminho === "/admin/fila";
  const emInicio = caminho === "/admin" || caminho === "/admin/";

  return (
    <>
      <header class="admin-cabecalho">
        <div class="admin-conteudo admin-cabecalho__interno">
          <span class="admin-cabecalho__marca">Recanto Paraíso <small>Administração</small></span>
          <nav aria-label="Administração">
            <LinkAdmin para="/admin" atual={emInicio}>
              Início
            </LinkAdmin>
            <LinkAdmin para="/admin/casas" atual={emCasas}>
              Casas
            </LinkAdmin>
            <LinkAdmin para="/admin/reservas" atual={emReservas}>
              Reservas
            </LinkAdmin>
            <LinkAdmin para="/admin/fila" atual={emFila}>
              Fila
            </LinkAdmin>
            <LinkAdmin para="/admin/bloqueios" atual={emBloqueios}>
              Bloqueios
            </LinkAdmin>
          </nav>
          <div class="admin-cabecalho__conta">
            {identidade?.email !== undefined && <span class="admin-cabecalho__email">{identidade.email}</span>}
            <button type="button" class="botao botao--contorno botao--pequeno" onClick={sair}>
              Sair
            </button>
          </div>
        </div>
      </header>
      <main id="conteudo" class="admin-conteudo admin-principal">
        {children}
      </main>
    </>
  );
}
