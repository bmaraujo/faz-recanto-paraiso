/**
 * Confirma no servidor a cotação que o navegador já calculou (UC-P03, passos 4-5).
 *
 * O valor local é exibido de imediato e nunca é trocado por um indicador de carregamento:
 * este hook só produz o estado da CONFIRMAÇÃO.
 */
import { useEffect, useState } from "preact/hooks";

import { cotar, ErroApi } from "./api";
import { chaveDaEntrada, type EntradaDaCotacao, type EstadoDoServidor } from "./cotacao";
import { useDebounce } from "./useDebounce";

/** Troca de hóspedes dispara no máximo uma chamada a cada 400 ms (armadilha 4). */
export const ESPERA_DA_CONFIRMACAO_MS = 400;

const OCIOSO: EstadoDoServidor = { situacao: "ocioso" };
const CONFIRMANDO: EstadoDoServidor = { situacao: "confirmando" };

export function useCotacaoDoServidor(casaId: string, entrada: EntradaDaCotacao | undefined): EstadoDoServidor {
  const chaveAtual = entrada === undefined ? undefined : chaveDaEntrada(entrada);
  const chaveEstavel = useDebounce(chaveAtual, ESPERA_DA_CONFIRMACAO_MS);
  const [resposta, definirResposta] = useState<{ chave: string; estado: EstadoDoServidor }>();

  useEffect(() => {
    if (chaveEstavel === undefined) return;
    const [checkin, checkout, hospedes] = chaveEstavel.split("|") as [string, string, string];

    let valido = true;
    cotar({ casaId, checkin, checkout, hospedes: Number(hospedes) }).then(
      (dados) => valido && definirResposta({ chave: chaveEstavel, estado: { situacao: "ok", dados } }),
      (erro: unknown) => {
        if (!valido) return;
        const estado: EstadoDoServidor =
          erro instanceof ErroApi && erro.tipo === "REGRA" && erro.corpo !== undefined
            ? { situacao: "regra", mensagem: erro.corpo.mensagem }
            : { situacao: "falhou" };
        definirResposta({ chave: chaveEstavel, estado });
      },
    );
    return () => {
      valido = false;
    };
  }, [casaId, chaveEstavel]);

  if (chaveAtual === undefined) return OCIOSO;
  // Resposta de outra pergunta (as datas já mudaram) vale como "ainda confirmando".
  return resposta?.chave === chaveAtual ? resposta.estado : CONFIRMANDO;
}
