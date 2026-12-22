/**
 * Configuração pública (número do WhatsApp) para as ilhas que a usam.
 *
 * O WhatsApp é o único canal de contato do site, então uma falha passageira na
 * primeira chamada não pode apagar o botão até alguém recarregar a página. Por isso:
 *  - repete sozinho, poucas vezes e com espera crescente (sem martelar uma API fora do ar);
 *  - repete quando a aba volta a ficar visível (o usuário voltou, a rede pode ter voltado).
 * Se tudo falhar, o botão simplesmente não aparece e a página segue funcionando.
 */
import type { ConfigGeralPublica } from "@recanto/shared";
import { useEffect, useRef } from "preact/hooks";

import { obterConfigPublica } from "./api";
import { useRecurso, type EstadoRecurso } from "./useRecurso";

/** Esperas (ms) antes de cada nova tentativa automática: 2 repetições no total. */
export const ESPERAS_DE_REPETICAO_MS: readonly number[] = [3_000, 15_000];

export function useConfigPublica(): EstadoRecurso<ConfigGeralPublica> {
  const { estado, tentarNovamente } = useRecurso(obterConfigPublica, []);
  const repeticoesFeitas = useRef(0);
  const falhou = estado.situacao === "erro";

  useEffect(() => {
    if (!falhou) return;

    const aoVoltarParaAAba = () => {
      if (document.visibilityState === "visible") tentarNovamente();
    };
    document.addEventListener("visibilitychange", aoVoltarParaAAba);

    const espera = ESPERAS_DE_REPETICAO_MS[repeticoesFeitas.current];
    const temporizador =
      espera === undefined
        ? undefined
        : setTimeout(() => {
            repeticoesFeitas.current += 1;
            tentarNovamente();
          }, espera);

    return () => {
      document.removeEventListener("visibilitychange", aoVoltarParaAAba);
      clearTimeout(temporizador);
    };
  }, [falhou, tentarNovamente]);

  return estado;
}
