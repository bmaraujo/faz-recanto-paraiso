/**
 * Ilha: acompanhar a fila de espera pelo link com token (UC-P09). Consultar a página é
 * o que faz a promoção acontecer quando as datas liberam (não há e-mail nesta fase).
 */
import { formatarDataPtBr } from "@recanto/shared/datas";
import { useMemo, useState } from "preact/hooks";

import { ErroApi, consultarFila, sairDaFila, type EntradaDaFilaVista } from "../../lib/api";
import { caminhoDaReserva, formatarPrazo, lerIdentificacaoDaUrl, rumoDoErro } from "../../lib/pedido";
import { useRecurso } from "../../lib/useRecurso";
import { Carregando, Erro } from "./Estados";

const TITULO: Record<EntradaDaFilaVista["status"], string> = {
  AGUARDANDO: "Você está na fila",
  PROMOVIDA: "As datas ficaram para você!",
  ENCERRADA: "A fila destas datas foi encerrada",
  EXPIRADA: "Seu lugar na fila venceu",
  CANCELADA: "Você saiu da fila",
};

export function AcompanharFila() {
  const identificacao = useMemo(() => lerIdentificacaoDaUrl(window.location.search), []);
  const { estado, tentarNovamente } = useRecurso(
    () => (identificacao === undefined ? Promise.reject(new ErroApi("NAO_ENCONTRADO", 404)) : consultarFila(identificacao.id, identificacao.token)),
    [identificacao?.id, identificacao?.token],
  );
  const [saindo, definirSaindo] = useState<"nao" | "confirmando" | "enviando">("nao");
  const [saiu, definirSaiu] = useState(false);
  const [aviso, definirAviso] = useState<string>();

  if (estado.situacao === "carregando") return <Carregando />;
  if (estado.situacao === "erro") {
    if (estado.erro instanceof ErroApi && estado.erro.tipo === "NAO_ENCONTRADO") {
      return (
        <div class="mensagem" role="status">
          <h1>Não encontramos esta entrada na fila</h1>
          <p>Confira se o link está completo.</p>
          <a class="botao" href="/casas">Ver as casas</a>
        </div>
      );
    }
    return <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />;
  }

  const entrada: EntradaDaFilaVista = saiu ? { ...estado.dados, status: "CANCELADA" } : estado.dados;

  async function sair(): Promise<void> {
    if (identificacao === undefined) return;
    definirSaindo("enviando");
    try {
      await sairDaFila(identificacao.id, identificacao.token);
      definirSaiu(true);
      definirAviso(undefined);
    } catch (erro) {
      definirAviso(rumoDoErro(erro).mensagem);
    }
    definirSaindo("nao");
  }

  const datasConfirmadas = entrada.status === "AGUARDANDO" && entrada.datasConfirmadas === true;

  return (
    <article class="acompanhar" aria-labelledby="titulo-fila">
      <h1 id="titulo-fila">{datasConfirmadas ? "Estas datas foram confirmadas para outra pessoa" : TITULO[entrada.status]}</h1>
      <dl class="resumo">
        <dt>Casa</dt>
        <dd>{entrada.casaNome}</dd>
        <dt>Período</dt>
        <dd>
          {formatarDataPtBr(entrada.checkin)} a {formatarDataPtBr(entrada.checkout)}
        </dd>
      </dl>

      {datasConfirmadas && (
        <p>
          A reserva anterior foi confirmada, então estas datas não vão ficar livres. O proprietário vai falar com você. Que tal ver outras datas
          ou outra casa?
        </p>
      )}

      {entrada.status === "AGUARDANDO" && !datasConfirmadas && (
        <>
          <p>
            Sua posição: <strong>{entrada.posicao}º</strong>. Outra pessoa está com estas datas aguardando confirmação; se não for
            confirmada, as datas passam para a fila, por ordem de chegada.
          </p>
          <p>Volte a esta página para ver se as datas liberaram. Seu lugar vale até {formatarPrazo(entrada.expiraEm)}.</p>
        </>
      )}

      {entrada.status === "PROMOVIDA" && entrada.reservaId !== undefined && identificacao !== undefined && (
        <>
          <p>
            A reserva anterior não se confirmou e <strong>seguramos as datas para você</strong>. Código <strong>{entrada.codigo}</strong>. Fale
            com o proprietário para confirmar antes que o prazo termine.
          </p>
          {entrada.whatsappUrl !== undefined && (
            <a class="botao botao--grande" href={entrada.whatsappUrl} target="_blank" rel="noopener noreferrer">
              Abrir o WhatsApp
            </a>
          )}
          <a href={caminhoDaReserva(entrada.reservaId, identificacao.token)}>Ver prazo e detalhes da reserva</a>
        </>
      )}

      {entrada.status === "ENCERRADA" && <p>Estas datas foram confirmadas para outra pessoa. Que tal ver outras datas ou outra casa?</p>}
      {entrada.status === "EXPIRADA" && <p>Chegou perto demais da data de entrada para segurar o lugar. Fale direto com o proprietário.</p>}
      {aviso !== undefined && <p class="mensagem mensagem--erro" role="alert">{aviso}</p>}

      {entrada.status === "AGUARDANDO" && saindo === "nao" && (
        <button type="button" class="botao botao--contorno" onClick={() => definirSaindo("confirmando")}>
          Sair da fila
        </button>
      )}
      {saindo !== "nao" && (
        <div role="group" aria-label="Confirmar saída da fila" class="mensagem">
          <p>Você perde seu lugar na fila. Deseja sair?</p>
          <button type="button" class="botao" disabled={saindo === "enviando"} onClick={sair}>
            {saindo === "enviando" ? "Saindo…" : "Sim, sair da fila"}
          </button>{" "}
          <button type="button" class="botao botao--contorno" disabled={saindo === "enviando"} onClick={() => definirSaindo("nao")}>
            Voltar
          </button>
        </div>
      )}
      <a href="/casas">Ver outras casas</a>
    </article>
  );
}
