import { useEffect, useState } from "preact/hooks";

/** Valor que só acompanha `valor` depois de `esperaMs` sem mudar (UC-P03, armadilha 4). */
export function useDebounce<T>(valor: T, esperaMs: number): T {
  const [atrasado, definirAtrasado] = useState(valor);

  useEffect(() => {
    const temporizador = setTimeout(() => definirAtrasado(valor), esperaMs);
    return () => clearTimeout(temporizador);
  }, [valor, esperaMs]);

  return atrasado;
}
