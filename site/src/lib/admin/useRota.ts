/**
 * Navegação do backoffice (SPA) sobre a History API. Sem biblioteca: são poucas rotas, e o
 * que importa é só (1) saber o caminho atual e (2) trocar de tela sem recarregar a página.
 */
import { useCallback, useEffect, useState } from "preact/hooks";

export interface Navegacao {
  caminho: string;
  navegar: (destino: string, opcoes?: { substituir?: boolean }) => void;
}

export function useRota(): Navegacao {
  const [caminho, definirCaminho] = useState(() => window.location.pathname);

  useEffect(() => {
    // Botão "voltar" e "avançar" do navegador.
    const aoMudar = (): void => definirCaminho(window.location.pathname);
    window.addEventListener("popstate", aoMudar);
    return () => window.removeEventListener("popstate", aoMudar);
  }, []);

  const navegar = useCallback((destino: string, opcoes: { substituir?: boolean } = {}) => {
    // `new URL` com a origem atual recusa, na prática, destino de outro site: a SPA só navega para dentro.
    const url = new URL(destino, window.location.origin);
    if (url.origin !== window.location.origin) return;
    const relativo = `${url.pathname}${url.search}`;
    if (opcoes.substituir === true) window.history.replaceState(null, "", relativo);
    else window.history.pushState(null, "", relativo);
    definirCaminho(url.pathname);
  }, []);

  return { caminho, navegar };
}
