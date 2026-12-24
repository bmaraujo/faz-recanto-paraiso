/** O que as telas do backoffice recebem de `AppAdmin`: a API, a navegação e como sair. */
import { createContext } from "preact";
import { useContext } from "preact/hooks";

import type { ClienteAdmin } from "../../lib/admin/apiAdmin";
import type { Identidade } from "../../lib/admin/sessao";

export interface ContextoDoAdmin {
  cliente: ClienteAdmin;
  identidade: Identidade | undefined;
  navegar: (destino: string, opcoes?: { substituir?: boolean }) => void;
  /** A sessão acabou no meio de uma ação: volta ao login e depois a esta mesma rota. */
  aoSessaoExpirada: () => void;
  sair: () => void;
}

export const ContextoAdmin = createContext<ContextoDoAdmin | undefined>(undefined);

export function useAdmin(): ContextoDoAdmin {
  const contexto = useContext(ContextoAdmin);
  if (contexto === undefined) throw new Error("useAdmin fora de <AppAdmin>");
  return contexto;
}
