/**
 * Reservas do backoffice (UC-A06..A09): ver os pedidos, confirmar, recusar, cancelar e estender o
 * prazo. Depois de cada ação a lista é recarregada do servidor: quem decide o estado é ele.
 *
 * Sem e-mail nesta fase: a tela diz, a cada ação, que o hóspede precisa ser avisado pelo WhatsApp.
 */
import { formatarDataPtBr, hojeEmSaoPaulo } from "@recanto/shared/datas";
import { formatarMoeda } from "@recanto/shared/formato";
import { useState } from "preact/hooks";

import type { EntradaDaFilaDoAdmin, ReservaDoAdmin, ResultadoDeAcaoNaReserva } from "../../lib/admin/apiAdmin";
import {
  EXTENSOES_DE_PRAZO,
  ROTULO_DA_ABA,
  ROTULO_DA_ORIGEM,
  ROTULO_DO_STATUS,
  STATUS_DA_ABA,
  analisarDesconto,
  analisarMotivo,
  filaDaReserva,
  linkParaFalarComOHospede,
  prazoRestante,
  type AbaDeReservas,
} from "../../lib/admin/reservasAdmin";
import { useRecurso } from "../../lib/useRecurso";

import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";
import { LinkAdmin } from "./LinkAdmin";

interface Carga {
  reservas: ReservaDoAdmin[];
  fila: EntradaDaFilaDoAdmin[];
}

type Acao = "confirmar" | "recusar" | "cancelar";

function Cartao({
  reserva,
  fila,
  aoMudar,
}: {
  reserva: ReservaDoAdmin;
  fila: EntradaDaFilaDoAdmin[];
  aoMudar: (resultado: ResultadoDeAcaoNaReserva) => void;
}) {
  const { cliente } = useAdmin();
  const [acao, definirAcao] = useState<Acao>();
  const [desconto, definirDesconto] = useState("");
  const [texto, definirTexto] = useState("");
  const [problema, definirProblema] = useState<string>();
  const [falha, definirFalha] = useState<unknown>();
  const [ocupado, definirOcupado] = useState(false);

  const quemEspera = filaDaReserva(reserva, fila);
  const prazo = prazoRestante(reserva.expiraEm, new Date());
  const linkDoHospede = linkParaFalarComOHospede(reserva);

  function fechar(): void {
    definirAcao(undefined);
    definirProblema(undefined);
    definirFalha(undefined);
    definirTexto("");
    definirDesconto("");
  }

  async function executar(chamada: () => Promise<ResultadoDeAcaoNaReserva>): Promise<void> {
    definirOcupado(true);
    definirFalha(undefined);
    try {
      aoMudar(await chamada());
      fechar();
    } catch (erro) {
      definirFalha(erro);
    } finally {
      definirOcupado(false);
    }
  }

  function confirmar(): void {
    const analise = analisarDesconto(desconto);
    if (!analise.ok) return definirProblema(analise.mensagem);
    definirProblema(undefined);
    void executar(() =>
      cliente.confirmarReserva(reserva.reservaId, {
        ...(analise.centavos > 0 ? { descontoCentavos: analise.centavos } : {}),
        ...(texto.trim() === "" ? {} : { observacaoInterna: texto.trim() }),
      }),
    );
  }

  function recusarOuCancelar(): void {
    const analise = analisarMotivo(texto);
    if (!analise.ok) return definirProblema(analise.mensagem);
    definirProblema(undefined);
    void executar(() =>
      acao === "recusar"
        ? cliente.recusarReserva(reserva.reservaId, analise.motivo)
        : cliente.cancelarReserva(reserva.reservaId, analise.motivo, false),
    );
  }

  return (
    <li class="admin-cartao" data-reserva={reserva.reservaId}>
      <div class="admin-cartao__topo">
        <strong>{reserva.casaNome}</strong>
        <span class="etiqueta">{ROTULO_DO_STATUS[reserva.status]}</span>
        <span class="etiqueta etiqueta--suave">{ROTULO_DA_ORIGEM[reserva.origem]}</span>
      </div>
      <p>
        {formatarDataPtBr(reserva.checkin)} a {formatarDataPtBr(reserva.checkout)} · {reserva.hospedes}{" "}
        {reserva.hospedes === 1 ? "hóspede" : "hóspedes"} · <strong>{formatarMoeda(reserva.valores.totalCentavos)}</strong>
      </p>
      <p>
        {reserva.hospede.nome} · {reserva.hospede.telefone || reserva.hospede.email}
        {linkDoHospede !== undefined && (
          <>
            {" "}
            <a href={linkDoHospede} target="_blank" rel="noopener noreferrer">
              Falar no WhatsApp
            </a>
          </>
        )}
      </p>
      {prazo !== undefined && reserva.status === "SOLICITADA" && <p class="campo__ajuda">Prazo: {prazo}.</p>}
      {reserva.motivoInterno !== undefined && <p class="campo__ajuda">
          {reserva.canal !== undefined && (reserva.status === "CONFIRMADA" || reserva.status === "CONCLUIDA")
            ? "Observação"
            : "Motivo registrado"}
          : {reserva.motivoInterno}
        </p>}
      {reserva.status === "SOLICITADA" && quemEspera.length > 0 && (
        <p class="mensagem" role="status">
          {quemEspera.length} {quemEspera.length === 1 ? "pessoa aguarda" : "pessoas aguardam"} na fila por estas datas.
        </p>
      )}

      {acao === undefined && (reserva.status === "SOLICITADA" || reserva.status === "CONFIRMADA") && (
        <div class="admin-cartao__acoes">
          {reserva.status === "SOLICITADA" && (
            <>
              <button type="button" class="botao botao--pequeno" onClick={() => definirAcao("confirmar")}>Confirmar</button>
              <button type="button" class="botao botao--contorno botao--pequeno" onClick={() => definirAcao("recusar")}>Recusar</button>
              {EXTENSOES_DE_PRAZO.map((extensao) => (
                <button
                  key={extensao.horas}
                  type="button"
                  class="botao botao--contorno botao--pequeno"
                  disabled={ocupado}
                  onClick={() => void executar(() => cliente.estenderPrazo(reserva.reservaId, extensao.horas))}
                >
                  Prazo {extensao.rotulo}
                </button>
              ))}
            </>
          )}
          {reserva.status === "CONFIRMADA" && (
            <button type="button" class="botao botao--contorno botao--pequeno" onClick={() => definirAcao("cancelar")}>Cancelar reserva</button>
          )}
        </div>
      )}

      {acao === "confirmar" && (
        <div class="confirmar-exclusao" role="group" aria-label="Confirmar reserva">
          <p>
            Confirmar bloqueia as datas na hora.
            {quemEspera.length > 0 &&
              ` Há ${String(quemEspera.length)} ${quemEspera.length === 1 ? "pessoa" : "pessoas"} na fila destas datas: elas NÃO são avisadas sozinhas e ficam na tela Fila até você avisar.`}{" "}
            O hóspede não recebe e-mail: avise pelo WhatsApp.
          </p>
          <label>
            Desconto combinado (R$, opcional)
            <input value={desconto} inputMode="decimal" onInput={(e) => definirDesconto(e.currentTarget.value)} />
          </label>
          <label>
            Observação interna (opcional)
            <input value={texto} maxLength={500} onInput={(e) => definirTexto(e.currentTarget.value)} />
          </label>
          {problema !== undefined && <p class="campo__ajuda campo__ajuda--alerta" role="alert">{problema}</p>}
          <div class="confirmar-exclusao__botoes">
            <button type="button" class="botao botao--pequeno" disabled={ocupado} onClick={confirmar}>
              {ocupado ? "Confirmando…" : "Confirmar reserva"}
            </button>
            <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado} onClick={fechar}>Voltar</button>
          </div>
        </div>
      )}

      {(acao === "recusar" || acao === "cancelar") && (
        <div class="confirmar-exclusao" role="group" aria-label={acao === "recusar" ? "Recusar pedido" : "Cancelar reserva"}>
          <p>
            {acao === "recusar" ? "Recusar libera as datas" : "Cancelar libera as datas"}
            {quemEspera.length > 0 ? " e promove o primeiro da fila" : ""}. Avise o hóspede pelo WhatsApp.
          </p>
          <label>
            Motivo (só você vê)
            <input value={texto} maxLength={500} onInput={(e) => definirTexto(e.currentTarget.value)} />
          </label>
          {problema !== undefined && <p class="campo__ajuda campo__ajuda--alerta" role="alert">{problema}</p>}
          <div class="confirmar-exclusao__botoes">
            <button type="button" class="botao botao--perigo botao--pequeno" disabled={ocupado} onClick={recusarOuCancelar}>
              {ocupado ? "Enviando…" : acao === "recusar" ? "Recusar pedido" : "Cancelar reserva"}
            </button>
            <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado} onClick={fechar}>Voltar</button>
          </div>
        </div>
      )}

      {acao === undefined && (reserva.status === "CONFIRMADA" || reserva.status === "CONCLUIDA") && (
        <p>
          <LinkAdmin para={`/admin/reservas/${reserva.reservaId}`}>Editar reserva</LinkAdmin>
        </p>
      )}

      <div aria-live="polite">
        {falha !== undefined && <Erro erro={falha} aoTentarNovamente={() => definirFalha(undefined)} />}
      </div>
    </li>
  );
}

interface AvisoDaAcao {
  texto: string;
  /** Quantas pessoas da fila o admin ainda precisa avisar (só ao confirmar). */
  filaParaAvisar: number;
}

interface EstadoDaTela {
  aba: AbaDeReservas;
  definirAba: (aba: AbaDeReservas) => void;
  /** Vive fora de `Conteudo`: recarregar a lista remonta o conteúdo, e o aviso não pode sumir com ele. */
  aviso: AvisoDaAcao | undefined;
  definirAviso: (aviso: AvisoDaAcao) => void;
}

function Conteudo({ inicial, aoRecarregar, tela }: { inicial: Carga; aoRecarregar: () => void; tela: EstadoDaTela }) {
  const { aba, definirAba, aviso, definirAviso } = tela;
  const hoje = hojeEmSaoPaulo(new Date());

  const visiveis = inicial.reservas
    .filter((r) => STATUS_DA_ABA[aba].includes(r.status))
    // Pendentes e confirmadas: as próximas primeiro; encerradas: as mais recentes primeiro.
    .sort((a, b) => (aba === "encerradas" ? b.checkin.localeCompare(a.checkin) : a.checkin.localeCompare(b.checkin)))
    .filter((r) => aba === "encerradas" || r.checkout >= hoje);

  function aoMudar(resultado: ResultadoDeAcaoNaReserva): void {
    const partes = [`Reserva ${ROTULO_DO_STATUS[resultado.reserva.status].toLowerCase()}.`];
    if (resultado.avisoEmail !== null) partes.push(resultado.avisoEmail);
    definirAviso({ texto: partes.join(" "), filaParaAvisar: resultado.filaParaAvisar ?? 0 });
    aoRecarregar();
  }

  return (
    <>
      <div role="tablist" aria-label="Situação" class="admin-abas">
        {(Object.keys(STATUS_DA_ABA) as AbaDeReservas[]).map((chave) => (
          <button key={chave} type="button" role="tab" aria-selected={aba === chave} class={aba === chave ? "botao botao--pequeno" : "botao botao--contorno botao--pequeno"} onClick={() => definirAba(chave)}>
            {ROTULO_DA_ABA[chave]} ({inicial.reservas.filter((r) => STATUS_DA_ABA[chave].includes(r.status) && (chave === "encerradas" || r.checkout >= hoje)).length})
          </button>
        ))}
      </div>
      {aviso !== undefined && (
        <div class="mensagem" role="status">
          <p>{aviso.texto}</p>
          {aviso.filaParaAvisar > 0 && (
            <p>
              <strong>
                {aviso.filaParaAvisar} {aviso.filaParaAvisar === 1 ? "pessoa estava" : "pessoas estavam"} na fila destas datas e precisa
                {aviso.filaParaAvisar === 1 ? "" : "m"} ser avisada pelo WhatsApp.
              </strong>{" "}
              <LinkAdmin para="/admin/fila">Ver a fila e avisar</LinkAdmin>
            </p>
          )}
        </div>
      )}
      {visiveis.length === 0 ? (
        <p class="mensagem" role="status">Nenhuma reserva aqui.</p>
      ) : (
        <ul class="admin-lista">
          {visiveis.map((reserva) => (
            <Cartao key={reserva.reservaId} reserva={reserva} fila={inicial.fila} aoMudar={aoMudar} />
          ))}
        </ul>
      )}
    </>
  );
}

export function TelaDeReservas() {
  const { cliente } = useAdmin();
  const [aba, definirAba] = useState<AbaDeReservas>("pendentes");
  const [aviso, definirAviso] = useState<AvisoDaAcao>();
  const { estado, tentarNovamente } = useRecurso(
    async (): Promise<Carga> => {
      const [reservas, fila] = await Promise.all([cliente.listarReservas(), cliente.listarFila()]);
      return { reservas, fila };
    },
    [cliente],
  );

  return (
    <section aria-labelledby="titulo-reservas">
      <div class="admin-titulo">
        <h1 id="titulo-reservas">Reservas</h1>
        <LinkAdmin para="/admin/reservas/nova">Nova reserva</LinkAdmin>
      </div>
      <p class="campo__ajuda">
        Pedidos feitos pelo site e pelo WhatsApp. Eles seguram as datas até o prazo; confirme para bloquear de vez.
      </p>
      {estado.situacao === "carregando" && <Carregando />}
      {estado.situacao === "erro" && <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />}
      {estado.situacao === "ok" && <Conteudo inicial={estado.dados} aoRecarregar={tentarNovamente} tela={{ aba, definirAba, aviso, definirAviso }} />}
    </section>
  );
}
