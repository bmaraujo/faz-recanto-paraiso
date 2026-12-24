import type { ComponentChildren } from "preact";

import { useAdmin } from "./contexto";

/**
 * Link da SPA: troca de tela sem recarregar. Mantém o `href` real, então "abrir em nova aba",
 * copiar o link e navegar pelo teclado continuam funcionando.
 */
export function LinkAdmin({
  para,
  atual = false,
  classe,
  children,
}: {
  para: string;
  atual?: boolean;
  classe?: string;
  children: ComponentChildren;
}) {
  const { navegar } = useAdmin();
  return (
    <a
      href={para}
      class={classe}
      aria-current={atual ? "page" : undefined}
      onClick={(evento) => {
        // Clique com Ctrl/Cmd/Shift ou botão do meio: deixa o navegador abrir em outra aba.
        if (evento.defaultPrevented || evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
        evento.preventDefault();
        navegar(para);
      }}
    >
      {children}
    </a>
  );
}
