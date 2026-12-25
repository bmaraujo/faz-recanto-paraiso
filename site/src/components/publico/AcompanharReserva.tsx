/**
 * Ilha: acompanhar e cancelar uma reserva pelo link com token (UC-P06). Lê `?id=&t=` da
 * URL no navegador. O token nunca vai para a mensagem do WhatsApp nem para o log.
 */
import { useMemo, useState } from "preact/hooks";

import { ErroApi, cancelarSolicitacao, consultarSolicitacao, type SolicitacaoVista } from "../../lib/api";
import { formatarDataPtBr } from "@recanto/shared/datas";
import { formatarPrazo, lerIdentificacaoDaUrl, rumoDoErro } from "../../lib/pedido";
import { useRecurso } from "../../lib/useRecurso";
import { Carregando, Erro } from "./Estados";

const SITUACAO: Record<SolicitacaoVista["status"], string> = {
  SOLICITADA: "Aguardando confirmação do proprietário",
  CONFIRMADA: "Reserva confirmada",
  RECUSADA: "Pedido recusado",
  EXPIRADA: "Prazo encerrado",
  CANCELADA: "Reserva cancelada",
  CONCLUIDA: "Estadia concluída",
};

function Resumo({ r }: { r: SolicitacaoVista }) {
  return (
    <dl class="resumo">
      <dt>Casa</dt>
      <dd>{r.casaNome}</dd>
      <dt>Período</dt>
      <dd>
        {formatarDataPtBr(r.checkin)} a {formatarDataPtBr(r.checkout)}
      </dd>
      <dt>Código</dt>
      <dd>{r.codigo}</dd>
    </dl>
  );
}

export function AcompanharReserva() {
  const identificacao = useMemo(() => lerIdentificacaoDaUrl(window.location.search), []);
  const { estado, tentarNovamente } = useRecurso(
    () => (identificacao === undefined ? Promise.reject(new ErroApi("NAO_ENCONTRADO", 404)) : consultarSolicitacao(identificacao.id, identificacao.token)),
    [identificacao?.id, identificacao?.token],
  );
  const [cancelando, definirCancelando] = useState<"nao" | "confirmando" | "enviando">("nao");
  const [vista, definirVista] = useState<SolicitacaoVista>();
  const [aviso, definirAviso] = useState<string>();

  if (estado.situacao === "carregando") return <Carregando />;
  if (estado.situacao === "erro") {
    if (estado.erro instanceof ErroApi && estado.erro.tipo === "NAO_ENCONTRADO") {
      return (
        <div class="mensagem" role="status">
          <h1>Não encontramos esta solicitação</h1>
          <p>Confira se o link está completo. Se precisar, fale direto com o proprietário.</p>
          <a class="botao" href="/casas">Ver as casas</a>
        </div>
      );
    }
    return <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />;
  }

  const reserva = vista ?? estado.dados;

  async function cancelar(): Promise<void> {
    if (identificacao === undefined) return;
    definirCancelando("enviando");
    try {
      definirVista(await cancelarSolicitacao(identificacao.id, identificacao.token));
      definirAviso(undefined);
    } catch (erro) {
      definirAviso(rumoDoErro(erro).mensagem);
    }
    definirCancelando("nao");
  }

  return (
    <article class="acompanhar" aria-labelledby="titulo-reserva">
      <h1 id="titulo-reserva">{SITUACAO[reserva.status]}</h1>
      <Resumo r={reserva} />
      {reserva.status === "SOLICITADA" && reserva.expiraEm !== undefined && (
        <p>
          Seguramos as datas até <strong>{formatarPrazo(reserva.expiraEm)}</strong>. Depois disso elas voltam a ficar livres.
        </p>
      )}
      {reserva.status === "CONFIRMADA" && <p>O proprietário confirmou. Para qualquer ajuste, fale direto com ele.</p>}
      {reserva.status === "EXPIRADA" && <p>O prazo terminou sem confirmação e as datas foram liberadas. Você pode fazer um novo pedido.</p>}
      {aviso !== undefined && <p class="mensagem mensagem--erro" role="alert">{aviso}</p>}

      {reserva.status === "SOLICITADA" && cancelando === "nao" && (
        <button type="button" class="botao botao--contorno" onClick={() => definirCancelando("confirmando")}>
          Cancelar este pedido
        </button>
      )}
      {cancelando !== "nao" && (
        <div role="group" aria-label="Confirmar cancelamento" class="mensagem">
          <p>Cancelar libera as datas para outras pessoas. Deseja cancelar?</p>
          <button type="button" class="botao" disabled={cancelando === "enviando"} onClick={cancelar}>
            {cancelando === "enviando" ? "Cancelando…" : "Sim, cancelar"}
          </button>{" "}
          <button type="button" class="botao botao--contorno" disabled={cancelando === "enviando"} onClick={() => definirCancelando("nao")}>
            Voltar
          </button>
        </div>
      )}
      <a href="/casas">Ver outras casas</a>
    </article>
  );
}
