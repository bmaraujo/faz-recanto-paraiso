/**
 * Disponibilidade de uma casa, carregada em pedaços de 3 meses e ACUMULADA (UC-P02):
 * navegar para frente e voltar nunca perde o que já veio (armadilha 3).
 *
 * Falha não "libera" nada: `carregadoAte` só avança com resposta boa, e o calendário
 * trata o que não foi carregado como indisponível para clique (E1/E2).
 */
import type { DataISO } from "@recanto/shared/datas";
import { useEffect, useState } from "preact/hooks";

import { obterDisponibilidade } from "./api";
import { primeiraConsulta, proximaConsulta } from "./calendario";

interface EstadoDaDisponibilidade {
  ocupadas: ReadonlySet<DataISO>;
  reservadas: ReadonlySet<DataISO>;
  carregadoAte: DataISO | undefined;
  carregando: boolean;
  falhou: boolean;
}

export interface Disponibilidade {
  ocupadas: ReadonlySet<DataISO>;
  reservadas: ReadonlySet<DataISO>;
  carregadoAte: DataISO | undefined;
  carregando: boolean;
  falhou: boolean;
  tentarNovamente: () => void;
  /** Descarta o que foi carregado e busca de novo (as datas mudaram no servidor). */
  recarregar: () => void;
}

const ESTADO_INICIAL: EstadoDaDisponibilidade = {
  ocupadas: new Set(),
  reservadas: new Set(),
  carregadoAte: undefined,
  carregando: true,
  falhou: false,
};

export function useDisponibilidade(casaId: string, hoje: DataISO, precisaAte: DataISO): Disponibilidade {
  const [estado, definirEstado] = useState<EstadoDaDisponibilidade>(ESTADO_INICIAL);
  const [tentativa, definirTentativa] = useState(0);

  useEffect(() => {
    const intervalo =
      estado.carregadoAte === undefined ? primeiraConsulta(hoje) : proximaConsulta(estado.carregadoAte, precisaAte);
    if (intervalo === undefined) return;

    // Resposta de uma consulta já superada (a aba mudou de mês, a casa trocou) é descartada.
    let valido = true;
    definirEstado((atual) => ({ ...atual, carregando: true, falhou: false }));

    obterDisponibilidade(casaId, intervalo.de, intervalo.ate).then(
      (resposta) => {
        if (!valido) return;
        definirEstado((atual) => ({
          ocupadas: new Set([...atual.ocupadas, ...resposta.noitesOcupadas]),
          // Servidor antigo (sem o campo): tudo o que não veio como reservado é tratado como ocupado.
          reservadas: new Set([...atual.reservadas, ...(resposta.noitesReservadas ?? [])]),
          carregadoAte: intervalo.ate,
          carregando: false,
          falhou: false,
        }));
      },
      () => {
        if (valido) definirEstado((atual) => ({ ...atual, carregando: false, falhou: true }));
      },
    );

    return () => {
      valido = false;
    };
    // Depois de um sucesso, `carregadoAte` muda e o efeito segue até cobrir `precisaAte`.
    // Depois de uma falha nada muda: só `tentativa` (o botão) dispara de novo.
  }, [casaId, hoje, precisaAte, estado.carregadoAte, tentativa]);

  return {
    ...estado,
    tentarNovamente: () => definirTentativa((n) => n + 1),
    recarregar: () => {
      definirEstado(ESTADO_INICIAL);
      definirTentativa((n) => n + 1);
    },
  };
}
