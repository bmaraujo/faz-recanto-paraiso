/**
 * Hook mínimo de carregamento para as ilhas: "carregando → ok | erro", com
 * "tentar novamente". Existe para as telas nunca ficarem num spinner sem fim nem
 * mostrarem dado de uma requisição antiga (corrida entre duas chamadas).
 */
import { useCallback, useEffect, useState } from "preact/hooks";

export type EstadoRecurso<T> =
  | { situacao: "carregando" }
  | { situacao: "ok"; dados: T }
  | { situacao: "erro"; erro: unknown };

export function useRecurso<T>(
  carregar: () => Promise<T>,
  dependencias: readonly unknown[],
): { estado: EstadoRecurso<T>; tentarNovamente: () => void } {
  const [estado, definirEstado] = useState<EstadoRecurso<T>>({ situacao: "carregando" });
  const [tentativa, definirTentativa] = useState(0);

  useEffect(() => {
    // Se as dependências mudam (ou o componente sai) antes da resposta chegar, a
    // resposta velha é descartada em vez de sobrescrever a nova.
    let valido = true;
    definirEstado({ situacao: "carregando" });

    carregar().then(
      (dados) => {
        if (valido) definirEstado({ situacao: "ok", dados });
      },
      (erro: unknown) => {
        if (valido) definirEstado({ situacao: "erro", erro });
      },
    );

    return () => {
      valido = false;
    };
    // `carregar` muda a cada render; quem decide quando recarregar são as dependências.
  }, [...dependencias, tentativa]);

  const tentarNovamente = useCallback(() => definirTentativa((n) => n + 1), []);
  return { estado, tentarNovamente };
}
