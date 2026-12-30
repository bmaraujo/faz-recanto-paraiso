/**
 * Pedido pelo WhatsApp e fila de espera (UC-P07, UC-P09, ADR-014).
 *
 * Com as datas escolhidas, o clique para falar no WhatsApp **reserva** as datas por um
 * prazo. Se as datas já estão reservadas por outra pessoa, o mesmo formulário vira entrada
 * na fila. Em qualquer falha da API o botão do WhatsApp sem reserva continua disponível:
 * conversar com o proprietário nunca depende de o pedido ter dado certo.
 */
import type { CasaPublicaDetalhe } from "@recanto/shared";
import { formatarTelefoneBr } from "@recanto/shared/contato";
import { useRef, useState } from "preact/hooks";

import {
  criarSolicitacao,
  entrarNaFila,
  type EntradaNaFilaCriada,
  type SolicitacaoCriada,
} from "../../lib/api";
import type { ModoDaSelecao } from "../../lib/calendario";
import {
  analisarPedido,
  caminhoDaFila,
  caminhoDaReserva,
  formatarPrazo,
  rumoDoErro,
  type ErrosDoPedido,
} from "../../lib/pedido";

interface Props {
  casa: CasaPublicaDetalhe;
  checkin: string;
  checkout: string;
  hospedes: number;
  modo: ModoDaSelecao;
  /** O link de sempre (sem reserva): o plano B quando o pedido não puder ser feito. */
  urlWhatsAppSemReserva: string | undefined;
  /** As datas mudaram no servidor: o calendário precisa recarregar. */
  aoPrecisarAtualizar: () => void;
}

type Situacao =
  | { tipo: "fechado" }
  | { tipo: "editando"; erros: ErrosDoPedido; aviso?: string; podeEntrarNaFila?: boolean }
  | { tipo: "enviando" }
  | { tipo: "reservado"; reserva: SolicitacaoCriada }
  | { tipo: "na-fila"; entrada: EntradaNaFilaCriada };

function BotaoWhatsAppSemReserva({ url, texto }: { url: string | undefined; texto: string }) {
  if (url === undefined) return null;
  return (
    <a class="botao botao--contorno" href={url} target="_blank" rel="noopener noreferrer">
      {texto}
    </a>
  );
}

/** Aba em branco aberta no clique; `null` se o navegador bloquear (então o botão "Abrir o WhatsApp" segue na tela). */
function abrirAbaEmBranco(): Window | null {
  const aba = window.open("", "_blank");
  if (aba !== null) aba.opener = null; // a página do WhatsApp não precisa controlar a nossa
  return aba;
}

/** Leva a aba ao WhatsApp. Sem aba (bloqueada) ou sem link, nada acontece: o botão da tela cobre. */
function irParaOWhatsApp(aba: Window | null, url: string | undefined): void {
  if (url === undefined) {
    aba?.close();
    return;
  }
  if (aba !== null) aba.location.href = url;
}

export function PedidoDeReserva(props: Props) {
  const { casa, checkin, checkout, hospedes, modo, urlWhatsAppSemReserva } = props;
  const [situacao, definirSituacao] = useState<Situacao>({ tipo: "fechado" });
  const [modoAtual, definirModoAtual] = useState<ModoDaSelecao>(modo);
  const abertoEm = useRef(0);

  // Se a pessoa escolher outras datas, o formulário volta ao início para não enviar as antigas.
  const chave = `${checkin}|${checkout}|${modo}`;
  const chaveAnterior = useRef(chave);
  if (chaveAnterior.current !== chave) {
    chaveAnterior.current = chave;
    definirModoAtual(modo);
    if (situacao.tipo !== "fechado" && situacao.tipo !== "enviando") definirSituacao({ tipo: "fechado" });
  }

  const [campos, definirCampos] = useState({ nome: "", email: "", telefone: "", aceite: false, armadilha: "" });

  /** Atualização funcional: o autopreenchimento do navegador dispara vários `input` antes de redesenhar. */
  function alterar<K extends keyof typeof campos>(campo: K, valor: (typeof campos)[K]): void {
    definirCampos((atual) => ({ ...atual, [campo]: valor }));
  }

  function abrir(): void {
    abertoEm.current = Date.now();
    definirSituacao({ tipo: "editando", erros: {} });
  }

  async function enviar(evento: Event): Promise<void> {
    evento.preventDefault();
    const analise = analisarPedido(campos);
    if (!analise.ok) {
      definirSituacao({ tipo: "editando", erros: analise.erros });
      return;
    }
    definirSituacao({ tipo: "enviando" });

    // O navegador só deixa abrir uma aba nova dentro do clique. Abrimos já, em branco, e a levamos ao
    // WhatsApp quando a reserva existir; se o envio falhar, a aba é fechada.
    const abaDoWhatsApp = abrirAbaEmBranco();

    const dados = {
      casaId: casa.casaId,
      checkin,
      checkout,
      hospedes,
      ...analise.contato,
      _hp: campos.armadilha,
      _t: Date.now() - abertoEm.current,
    };

    try {
      if (modoAtual === "FILA") {
        const entrada = await entrarNaFila({ ...dados, aceiteAviso: true, aceitePrivacidade: true });
        definirSituacao({ tipo: "na-fila", entrada });
        // Quem entra na fila ainda não tem reserva: a conversa é a de sempre, sem código.
        irParaOWhatsApp(abaDoWhatsApp, urlWhatsAppSemReserva);
      } else {
        const reserva = await criarSolicitacao({ ...dados, canal: "WHATSAPP", aceiteTermos: true });
        definirSituacao({ tipo: "reservado", reserva });
        irParaOWhatsApp(abaDoWhatsApp, reserva.whatsappUrl);
      }
      props.aoPrecisarAtualizar();
    } catch (erro) {
      abaDoWhatsApp?.close();
      const rumo = rumoDoErro(erro);
      if (rumo.tipo === "DATAS_TOMADAS") {
        // Alguém foi mais rápido: atualiza o calendário e, se couber, oferece a fila.
        props.aoPrecisarAtualizar();
        if (rumo.podeEntrarNaFila) definirModoAtual("FILA");
        definirSituacao({ tipo: "editando", erros: {}, aviso: rumo.mensagem, podeEntrarNaFila: rumo.podeEntrarNaFila });
      } else {
        definirSituacao({ tipo: "editando", erros: {}, aviso: rumo.mensagem });
      }
    }
  }

  if (situacao.tipo === "reservado") {
    const { reserva } = situacao;
    return (
      <section class="pedido pedido--ok" aria-live="polite" aria-labelledby="titulo-pedido">
        <h3 id="titulo-pedido">Datas reservadas para você</h3>
        <p>
          Seu código é <strong>{reserva.codigo}</strong>. Seguramos estas datas até <strong>{formatarPrazo(reserva.expiraEm)}</strong>{" "}
          enquanto você combina tudo com o proprietário. Se a reserva não for confirmada até lá, as datas voltam a ficar livres.
        </p>
        {reserva.whatsappUrl !== undefined ? (
          <a class="botao botao--grande" href={reserva.whatsappUrl} target="_blank" rel="noopener noreferrer">
            Abrir o WhatsApp
          </a>
        ) : (
          <p>Fale com o proprietário e informe o código acima.</p>
        )}
        <p>
          <a href={caminhoDaReserva(reserva.reservaId, reserva.token)}>Acompanhar ou cancelar esta reserva</a>
        </p>
        <p class="campo__ajuda">Guarde o link acima: é com ele que você acompanha o pedido.</p>
      </section>
    );
  }

  if (situacao.tipo === "na-fila") {
    const { entrada } = situacao;
    return (
      <section class="pedido pedido--ok" aria-live="polite" aria-labelledby="titulo-pedido">
        <h3 id="titulo-pedido">Você está na fila</h3>
        <p>
          Estas datas estão reservadas por outra pessoa e <strong>você não tem a reserva ainda</strong>. Se aquela reserva não for
          confirmada, as datas passam para você e seguramos por um prazo.
        </p>
        <p>
          <strong>Guarde este link</strong>: é por ele que você descobre se as datas liberaram.
        </p>
        <a class="botao botao--grande" href={caminhoDaFila(entrada.esperaId, entrada.token)}>
          Acompanhar minha posição
        </a>
        <BotaoWhatsAppSemReserva url={urlWhatsAppSemReserva} texto="Falar com o proprietário no WhatsApp" />
      </section>
    );
  }

  if (situacao.tipo === "fechado") {
    return (
      <section class="pedido" aria-labelledby="titulo-pedido">
        <h3 id="titulo-pedido">{modoAtual === "FILA" ? "Estas datas estão reservadas" : "Gostou destas datas?"}</h3>
        {modoAtual === "FILA" ? (
          <p>
            Outra pessoa está com estas datas, aguardando a confirmação do proprietário. Você pode entrar na fila: se a reserva dela não for
            confirmada, as datas passam para você.
          </p>
        ) : (
          <p>Reserve e fale com o proprietário no WhatsApp. Seguramos as datas para você enquanto conversam.</p>
        )}
        <button type="button" class="botao botao--grande" onClick={abrir}>
          {modoAtual === "FILA" ? "Entrar na fila de espera" : "Reservar e falar no WhatsApp"}
        </button>
        <BotaoWhatsAppSemReserva url={urlWhatsAppSemReserva} texto="Só perguntar pelo WhatsApp, sem reservar" />
      </section>
    );
  }

  const enviando = situacao.tipo === "enviando";
  const erros = situacao.tipo === "editando" ? situacao.erros : {};
  const aviso = situacao.tipo === "editando" ? situacao.aviso : undefined;

  return (
    <section class="pedido" aria-labelledby="titulo-pedido">
      <h3 id="titulo-pedido">{modoAtual === "FILA" ? "Entrar na fila de espera" : "Seus dados para reservar"}</h3>
      {modoAtual === "FILA" && (
        <p class="mensagem" role="note">
          Entrar na fila <strong>não é uma reserva</strong>. Você só terá as datas se a reserva à frente não for confirmada.
        </p>
      )}
      {aviso !== undefined && (
        <div class="mensagem mensagem--erro" role="alert">
          <p>{aviso}</p>
          <BotaoWhatsAppSemReserva url={urlWhatsAppSemReserva} texto="Falar no WhatsApp mesmo assim" />
        </div>
      )}

      <form onSubmit={enviar} noValidate>
        <div class="campo campo--largo">
          <label for="pedido-nome">Nome completo</label>
          <input id="pedido-nome" autoComplete="name" value={campos.nome} aria-invalid={erros.nome !== undefined} aria-describedby={erros.nome === undefined ? undefined : "erro-nome"}
            onInput={(e) => alterar("nome", e.currentTarget.value)} />
          {erros.nome !== undefined && <small id="erro-nome" class="campo__ajuda campo__ajuda--alerta">{erros.nome}</small>}
        </div>
        <div class="campo campo--largo">
          <label for="pedido-email">E-mail</label>
          <input id="pedido-email" type="email" autoComplete="email" value={campos.email} aria-invalid={erros.email !== undefined} aria-describedby={erros.email === undefined ? undefined : "erro-email"}
            onInput={(e) => alterar("email", e.currentTarget.value)} />
          {erros.email !== undefined && <small id="erro-email" class="campo__ajuda campo__ajuda--alerta">{erros.email}</small>}
        </div>
        <div class="campo campo--largo">
          <label for="pedido-telefone">Telefone com DDD</label>
          <input id="pedido-telefone" type="tel" autoComplete="tel" inputMode="tel" placeholder="(11) 99999-9999" maxLength={20} value={campos.telefone} aria-invalid={erros.telefone !== undefined} aria-describedby={erros.telefone === undefined ? undefined : "erro-telefone"}
            onInput={(e) => alterar("telefone", formatarTelefoneBr(e.currentTarget.value))} />
          {erros.telefone !== undefined && <small id="erro-telefone" class="campo__ajuda campo__ajuda--alerta">{erros.telefone}</small>}
        </div>

        {/* Honeypot: fora da tela e do teclado. Uma pessoa não o preenche; um robô, sim. */}
        <div class="campo-armadilha" aria-hidden="true">
          <label for="pedido-site">Não preencha este campo</label>
          <input id="pedido-site" tabIndex={-1} autoComplete="off" value={campos.armadilha} onInput={(e) => alterar("armadilha", e.currentTarget.value)} />
        </div>

        <label class="campo-aceite">
          <input id="pedido-aceite" type="checkbox" checked={campos.aceite} onChange={(e) => alterar("aceite", e.currentTarget.checked)} />
          <span>
            {modoAtual === "FILA"
              ? "Entendi que entrar na fila não garante as datas e concordo em usar meus dados para este contato."
              : "Concordo em usar meus dados para falar sobre esta reserva."}
          </span>
        </label>
        {erros.aceite !== undefined && <small class="campo__ajuda campo__ajuda--alerta" role="alert">{erros.aceite}</small>}

        <p class="campo__ajuda">
          Usamos seu contato só para tratar desta reserva. Não há cobrança neste site. Leia a{" "}
          <a href="/privacidade" target="_blank" rel="noopener">
            política de privacidade
          </a>{" "}
          e os{" "}
          <a href="/termos" target="_blank" rel="noopener">
            termos de uso
          </a>
          .
        </p>

        <button type="submit" class="botao botao--grande" disabled={enviando}>
          {enviando ? "Enviando…" : modoAtual === "FILA" ? "Entrar na fila" : "Reservar e abrir o WhatsApp"}
        </button>
      </form>
    </section>
  );
}
