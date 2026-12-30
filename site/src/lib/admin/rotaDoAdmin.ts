/**
 * Rotas do backoffice (SPA). Poucas e simples, então não há biblioteca de roteamento: é uma função
 * pura que a tela chama a cada mudança de URL. Cresce junto com as telas (casa, fotos, preços...).
 * docs/03-tecnico/11-frontend.md#backoffice-admin.
 */
import { ehUlid } from "@recanto/shared/comum";

export type RotaDoAdmin =
  | { nome: "inicio" }
  | { nome: "casas" }
  | { nome: "casa-nova" }
  | { nome: "casa"; casaId: string }
  | { nome: "bloqueios" }
  | { nome: "config" }
  | { nome: "reservas" }
  | { nome: "reserva-nova" }
  | { nome: "reserva"; reservaId: string }
  | { nome: "fila" }
  | { nome: "callback" }
  | { nome: "desconhecida" };

const PREFIXO_DE_CASA = "/admin/casas/";
const PREFIXO_DE_RESERVA = "/admin/reservas/";

export function resolverRotaDoAdmin(caminho: string): RotaDoAdmin {
  const limpo = caminho.length > 1 ? caminho.replace(/\/$/, "") : caminho;
  switch (limpo) {
    case "/admin":
      return { nome: "inicio" };
    case "/admin/casas":
      return { nome: "casas" };
    case "/admin/casas/nova":
      return { nome: "casa-nova" };
    case "/admin/bloqueios":
      return { nome: "bloqueios" };
    case "/admin/reservas":
      return { nome: "reservas" };
    case "/admin/reservas/nova":
      return { nome: "reserva-nova" };
    case "/admin/config":
      return { nome: "config" };
    case "/admin/fila":
      return { nome: "fila" };
    case "/admin/callback":
      return { nome: "callback" };
  }

  if (limpo.startsWith(PREFIXO_DE_RESERVA)) {
    const reservaId = limpo.slice(PREFIXO_DE_RESERVA.length);
    if (ehUlid(reservaId)) return { nome: "reserva", reservaId };
  }

  if (limpo.startsWith(PREFIXO_DE_CASA)) {
    const casaId = limpo.slice(PREFIXO_DE_CASA.length);
    // Só um ULID é um identificador de casa: qualquer outra coisa nem vai à API.
    if (ehUlid(casaId)) return { nome: "casa", casaId };
  }
  return { nome: "desconhecida" };
}
