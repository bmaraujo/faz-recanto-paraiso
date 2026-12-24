/**
 * Rotas do backoffice (SPA). Poucas e simples, então não há biblioteca de roteamento: é uma função
 * pura que a tela chama a cada mudança de URL. Cresce junto com as telas (casa, fotos, preços...).
 * docs/03-tecnico/11-frontend.md#backoffice-admin.
 */
export type RotaDoAdmin =
  | { nome: "inicio" }
  | { nome: "casas" }
  | { nome: "callback" }
  | { nome: "desconhecida" };

export function resolverRotaDoAdmin(caminho: string): RotaDoAdmin {
  const limpo = caminho.length > 1 ? caminho.replace(/\/$/, "") : caminho;
  switch (limpo) {
    case "/admin":
      return { nome: "inicio" };
    case "/admin/casas":
      return { nome: "casas" };
    case "/admin/callback":
      return { nome: "callback" };
    default:
      return { nome: "desconhecida" };
  }
}
