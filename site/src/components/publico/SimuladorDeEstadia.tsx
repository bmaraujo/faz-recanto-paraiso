/**
 * Calendário + hóspedes + valor estimado (UC-P02 e UC-P03) numa só ilha, porque os
 * três compartilham a seleção. Fica na página da casa, ao lado dos valores.
 */
import type { CasaPublicaDetalhe } from "@recanto/shared";
import { ehErroCotacao } from "@recanto/shared/precos";
import { hojeEmSaoPaulo, type DataISO } from "@recanto/shared/datas";
import { useEffect, useMemo, useState } from "preact/hooks";

import { obterConfigPublica } from "../../lib/api";
import {
  calcularJanela,
  lerSelecaoDaUrl,
  modoDaSelecao,
  primeiroDiaDoMes,
  resolverClique,
  ultimoDiaDoMes,
  type AvisoDoCalendario,
  type Selecao,
} from "../../lib/calendario";
import { limitarHospedes, cotarLocalmente, montarVisao, type EntradaDaCotacao } from "../../lib/cotacao";
import { useCotacaoDoServidor } from "../../lib/useCotacaoDoServidor";
import { useDisponibilidade } from "../../lib/useDisponibilidade";
import { useRecurso } from "../../lib/useRecurso";
import { definirContextoWhatsApp, montarMensagem, montarUrlWhatsApp } from "../../lib/whatsapp";
import { Calendario } from "./Calendario";
import { Cotacao } from "./Cotacao";
import { PedidoDeReserva } from "./PedidoDeReserva";
import { Carregando, Erro } from "./Estados";

interface Config {
  antecedenciaMinimaDias: number;
  janelaReservaMeses: number;
  whatsapp: string;
}

function Simulador({ casa, config }: { casa: CasaPublicaDetalhe; config: Config }) {
  const hoje = useMemo(() => hojeEmSaoPaulo(new Date()), []);
  const janela = useMemo(
    () => calcularJanela(hoje, config.antecedenciaMinimaDias, config.janelaReservaMeses),
    [hoje, config.antecedenciaMinimaDias, config.janelaReservaMeses],
  );
  const limites = { primeiroMes: primeiroDiaDoMes(hoje), ultimoMes: primeiroDiaDoMes(janela.ultimoCheckin) };

  // A5: `?checkin=&checkout=` pré-seleciona (vem de um link de WhatsApp ou e-mail).
  const [selecao, definirSelecao] = useState<Selecao>(() => lerSelecaoDaUrl(window.location.search));
  const [aviso, definirAviso] = useState<AvisoDoCalendario>();
  const [mes, definirMes] = useState<DataISO>(() => {
    const inicial = primeiroDiaDoMes(selecao.checkin ?? janela.primeiroCheckin);
    return inicial < limites.primeiroMes || inicial > limites.ultimoMes ? limites.primeiroMes : inicial;
  });
  const [hospedes, definirHospedes] = useState(() =>
    limitarHospedes(casa.precos.hospedesInclusos, casa.capacidadeMaxima, 1),
  );
  // O texto digitado fica à parte do número válido: apagar o campo para digitar outro valor
  // não pode ser desfeito na hora. O texto só é normalizado ao sair do campo.
  const [textoHospedes, definirTextoHospedes] = useState(String(hospedes));
  const [passouDaCapacidade, definirPassouDaCapacidade] = useState(false);

  const precisaAte = ultimoDiaDoMes(mes);
  const disponibilidade = useDisponibilidade(casa.casaId, hoje, precisaAte);
  const coberto = disponibilidade.carregadoAte !== undefined && disponibilidade.carregadoAte >= precisaAte;
  const situacao = disponibilidade.falhou ? "erro" : coberto ? "pronto" : "carregando";

  const contexto = {
    ocupadas: disponibilidade.ocupadas,
    reservadas: disponibilidade.reservadas,
    janela,
    carregadoAte: disponibilidade.carregadoAte,
  };
  const modo = modoDaSelecao(selecao, contexto);

  const entrada: EntradaDaCotacao | undefined =
    selecao.checkin !== undefined && selecao.checkout !== undefined
      ? { checkin: selecao.checkin, checkout: selecao.checkout, hospedes }
      : undefined;
  // Local: instantâneo e sem debounce. Servidor: confirma em segundo plano.
  const local = useMemo(
    () => (entrada === undefined ? undefined : cotarLocalmente(casa, entrada, hoje, config)),
    // `entrada` é recriada a cada render; as datas e os hóspedes são o que importa.
    [casa, selecao.checkin, selecao.checkout, hospedes, hoje, config],
  );
  // Mesma função dos dois lados: se a regra já falhou aqui, o servidor diria o mesmo (422).
  const entradaParaServidor = local !== undefined && ehErroCotacao(local) ? undefined : entrada;
  const visao = montarVisao(local, useCotacaoDoServidor(casa.casaId, entradaParaServidor));

  // O botão de WhatsApp (outra ilha) monta a mensagem com as datas escolhidas.
  useEffect(() => {
    definirContextoWhatsApp({
      tipo: "casa",
      nomeDaCasa: casa.nome,
      ...(selecao.checkin !== undefined && selecao.checkout !== undefined
        ? { checkin: selecao.checkin, checkout: selecao.checkout }
        : {}),
    });
  }, [casa.nome, selecao.checkin, selecao.checkout]);

  function aoClicarNoDia(data: DataISO): void {
    const resultado = resolverClique(selecao, data, contexto);
    definirSelecao(resultado.selecao);
    definirAviso(resultado.aviso);
  }

  function aoMudarHospedes(valor: string): void {
    definirTextoHospedes(valor);
    const pedido = Number(valor);
    if (valor.trim() === "" || !Number.isInteger(pedido) || pedido < 1) return; // espera o usuário terminar
    const limitado = limitarHospedes(pedido, casa.capacidadeMaxima, hospedes);
    definirPassouDaCapacidade(pedido > casa.capacidadeMaxima);
    definirHospedes(limitado);
    if (limitado !== pedido) definirTextoHospedes(String(limitado));
  }

  function aoSairDoCampoHospedes(): void {
    definirTextoHospedes(String(hospedes));
  }

  return (
    <section class="painel simulador" aria-labelledby="titulo-simulador">
      <h2 id="titulo-simulador">Consulte as datas e o valor</h2>

      <Calendario
        mes={mes}
        limites={limites}
        contexto={contexto}
        selecao={selecao}
        situacao={situacao}
        aviso={aviso}
        aoMudarMes={definirMes}
        aoClicarNoDia={aoClicarNoDia}
        aoLimpar={() => {
          definirSelecao({});
          definirAviso(undefined);
        }}
        aoTentarNovamente={disponibilidade.tentarNovamente}
      />

      <div class="campo">
        <label for="campo-hospedes">Hóspedes</label>
        <input
          id="campo-hospedes"
          type="number"
          inputMode="numeric"
          min={1}
          max={casa.capacidadeMaxima}
          value={textoHospedes}
          onInput={(evento) => aoMudarHospedes(evento.currentTarget.value)}
          onBlur={aoSairDoCampoHospedes}
        />
        <small class={passouDaCapacidade ? "campo__ajuda campo__ajuda--alerta" : "campo__ajuda"} aria-live="polite">
          {passouDaCapacidade ? "Essa casa comporta até " : "Capacidade máxima: "}
          {casa.capacidadeMaxima} {casa.capacidadeMaxima === 1 ? "pessoa" : "pessoas"}.
        </small>
      </div>

      {entrada === undefined ? (
        <p class="mensagem" role="status">
          Escolha a entrada e a saída no calendário para ver o valor estimado.
        </p>
      ) : (
        <Cotacao visao={visao} checkin={entrada.checkin} checkout={entrada.checkout} hospedes={entrada.hospedes} />
      )}

      {entrada !== undefined && modo !== undefined && local !== undefined && !ehErroCotacao(local) && (
        <PedidoDeReserva
          casa={casa}
          checkin={entrada.checkin}
          checkout={entrada.checkout}
          hospedes={entrada.hospedes}
          modo={modo}
          urlWhatsAppSemReserva={montarUrlWhatsApp(
            config.whatsapp,
            montarMensagem({ tipo: "casa", nomeDaCasa: casa.nome, checkin: entrada.checkin, checkout: entrada.checkout }),
          )}
          aoPrecisarAtualizar={disponibilidade.recarregar}
        />
      )}
    </section>
  );
}

export function SimuladorDeEstadia({ casa }: { casa: CasaPublicaDetalhe }) {
  // Janela de reserva e antecedência vêm da configuração pública; sem elas o calendário
  // não sabe o que é selecionável, então a falha aqui mostra erro (e não um calendário aberto).
  const { estado, tentarNovamente } = useRecurso(obterConfigPublica, []);

  if (estado.situacao === "carregando") return <Carregando />;
  if (estado.situacao === "erro") return <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />;
  return <Simulador casa={casa} config={estado.dados} />;
}
