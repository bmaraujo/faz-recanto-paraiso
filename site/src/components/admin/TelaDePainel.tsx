/**
 * Dashboard (UC-A18): a primeira tela do backoffice. Uma requisição; cada bloco que falhar mostra o
 * próprio erro sem derrubar os outros. Cada pendência leva à tela que a resolve.
 */
import type { Bloco, CasaHoje, LocacaoResumida, Painel, Pendencias, ProcuraPorCasa } from "@recanto/shared";
import { formatarDataPtBr } from "@recanto/shared/datas";
import { formatarMoeda } from "@recanto/shared/formato";
import { montarUrlWhatsApp } from "@recanto/shared/whatsapp";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";

import { prazoRestante } from "../../lib/admin/reservasAdmin";
import { useRecurso } from "../../lib/useRecurso";

import { CampoDeEscolha } from "./CamposDoFormulario";
import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";
import { GraficoDeProcura } from "./GraficoDeProcura";
import { LinkAdmin } from "./LinkAdmin";

const periodo = (inicio: string, fim: string): string => `${formatarDataPtBr(inicio)} a ${formatarDataPtBr(fim)}`;
const plural = (n: number, um: string, varios: string): string => `${String(n)} ${n === 1 ? um : varios}`;

const ROTULO_DO_QUE_FALTA: Record<string, string> = {
  fotos: "fotos",
  fotoPrincipal: "foto principal",
  textoAlternativo: "descrição das fotos",
  precos: "preços",
  resumo: "resumo",
  descricao: "descrição",
};

function WhatsApp({ telefone, nome }: { telefone: string; nome: string }) {
  const url = montarUrlWhatsApp(telefone, `Olá, ${nome.split(" ")[0] ?? ""}!`);
  if (url === undefined) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      Falar no WhatsApp
    </a>
  );
}

function Secao<T>({ titulo, bloco, aoTentar, children }: { titulo: string; bloco: Bloco<T>; aoTentar: () => void; children: (dados: T) => ComponentChildren }) {
  return (
    <section class="painel-secao">
      <h2>{titulo}</h2>
      {bloco.dados === null ? (
        <div class="mensagem mensagem--erro" role="alert">
          <p>{bloco.erro}</p>
          <button type="button" class="botao" onClick={aoTentar}>
            Tentar novamente
          </button>
        </div>
      ) : (
        children(bloco.dados)
      )}
    </section>
  );
}

function ParaResolver({ dados }: { dados: Pendencias }) {
  const { pedidos, filaParaAvisar, casasIncompletas } = dados;
  if (pedidos.length + filaParaAvisar.length + casasIncompletas.length === 0) return <p>Nenhuma pendência.</p>;
  const agora = new Date();
  return (
    <ul class="admin-lista">
      {pedidos.map((p) => (
        <li class="admin-cartao" key={p.reservaId}>
          <p>
            <strong>{p.expirada ? "Pedido com prazo vencido" : "Pedido a confirmar"}</strong> · {p.casaNome}
          </p>
          <p>
            {periodo(p.checkin, p.checkout)} · {p.hospedeNome} · {formatarMoeda(p.totalCentavos)}
          </p>
          <p class="campo__ajuda">{prazoRestante(p.expiraEm, agora)}</p>
          <p class="admin-cartao__acoes">
            <LinkAdmin para="/admin/reservas">Confirmar, recusar ou estender</LinkAdmin>
            <WhatsApp telefone={p.telefone} nome={p.hospedeNome} />
          </p>
        </li>
      ))}
      {filaParaAvisar.map((e) => (
        <li class="admin-cartao" key={e.esperaId}>
          <p>
            <strong>Avisar quem está na fila</strong> · {e.casaNome}
          </p>
          <p>
            {periodo(e.checkin, e.checkout)} · {e.hospedeNome}
          </p>
          <p class="admin-cartao__acoes">
            <LinkAdmin para="/admin/fila">Abrir a fila</LinkAdmin>
            <WhatsApp telefone={e.telefone} nome={e.hospedeNome} />
          </p>
        </li>
      ))}
      {casasIncompletas.map((c) => (
        <li class="admin-cartao" key={c.casaId}>
          <p>
            <strong>Casa fora do ar</strong> · {c.casaNome}
          </p>
          <p>Falta: {c.faltando.map((f) => ROTULO_DO_QUE_FALTA[f] ?? f).join(", ")}.</p>
          <p>
            <LinkAdmin para={`/admin/casas/${c.casaId}`}>Completar o cadastro</LinkAdmin>
          </p>
        </li>
      ))}
    </ul>
  );
}

function situacaoEmTexto(casa: CasaHoje): string {
  const ate = casa.ate === undefined ? "" : formatarDataPtBr(casa.ate);
  switch (casa.situacao) {
    case "ALUGADA":
      return `Alugada até ${ate}`;
    case "BLOQUEADA":
      return `Bloqueada até ${ate}${casa.motivo === undefined || casa.motivo === "" ? "" : ` (${casa.motivo})`}`;
    case "AGUARDANDO":
      return "Aguardando confirmação";
    case "LIVRE":
      return "Livre hoje";
  }
}

function CasasHoje({ casas }: { casas: CasaHoje[] }) {
  return (
    <ul class="admin-lista">
      {casas.map((casa) => (
        <li class="admin-cartao" key={casa.casaId}>
          <h3>
            <LinkAdmin para={`/admin/casas/${casa.casaId}`}>{casa.casaNome}</LinkAdmin>
          </h3>
          <p>
            <span class="etiqueta">{situacaoEmTexto(casa)}</span>
          </p>
          <p>
            {casa.proxima === undefined
              ? "Sem próxima locação."
              : `Próxima: ${periodo(casa.proxima.checkin, casa.proxima.checkout)}, ${casa.proxima.hospedeNome}.`}
          </p>
          <p class="admin-cartao__acoes">
            <LinkAdmin para="/admin/reservas">{plural(casa.pedidosAConfirmar, "pedido a confirmar", "pedidos a confirmar")}</LinkAdmin>
            <LinkAdmin para="/admin/fila">{plural(casa.naFila, "pessoa na fila", "pessoas na fila")}</LinkAdmin>
          </p>
        </li>
      ))}
    </ul>
  );
}

function Proximas({ locacoes }: { locacoes: LocacaoResumida[] }) {
  if (locacoes.length === 0) return <p>Nenhuma locação confirmada nos próximos 90 dias.</p>;
  return (
    <ul class="admin-lista">
      {locacoes.map((l) => (
        <li class="admin-cartao" key={l.reservaId}>
          <p>
            <strong>{periodo(l.checkin, l.checkout)}</strong> · {l.casaNome}
          </p>
          <p>
            {l.hospedeNome} · {plural(l.noites, "noite", "noites")} · {formatarMoeda(l.totalCentavos)}
          </p>
          <p>
            <LinkAdmin para={`/admin/reservas/${l.reservaId}`}>Ver ou editar</LinkAdmin>
          </p>
        </li>
      ))}
    </ul>
  );
}

function ProcuraPorData({ procura, casas }: { procura: ProcuraPorCasa; casas: Painel["casas"] }) {
  const [casaId, definirCasaId] = useState("");
  const resumo = (casaId === "" ? procura.geral : procura.porCasa[casaId]) ?? procura.geral;
  return (
    <>
      <CampoDeEscolha
        chave="painel.casa"
        rotulo="Casa"
        valor={casaId}
        opcoes={[{ valor: "", rotulo: "Todas as casas" }, ...casas.map((c) => ({ valor: c.casaId, rotulo: c.casaNome }))]}
        aoMudar={definirCasaId}
      />
      {resumo.porMes.length === 0 ? (
        <p>Ainda não há pedidos registrados.</p>
      ) : (
        <>
          {resumo.coletadaDesde !== undefined && <p class="campo__ajuda">Dados coletados desde {formatarDataPtBr(resumo.coletadaDesde)}.</p>}
          <GraficoDeProcura porMes={resumo.porMes} />
          <h3>Datas mais pedidas</h3>
          <ul>
            {resumo.maisPedidas.map((d) => (
              <li key={d.data}>
                {formatarDataPtBr(d.data)}: {plural(d.pedidos, "pedido", "pedidos")}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Conteudo({ painel, aoTentar }: { painel: Painel; aoTentar: () => void }) {
  if (painel.casas.length === 0) {
    return (
      <p class="mensagem">
        Comece cadastrando a primeira casa. <LinkAdmin para="/admin/casas/nova">Cadastrar casa</LinkAdmin>
      </p>
    );
  }
  const periodos = painel.periodos.dados;
  return (
    <>
      {periodos?.map((p) => (
        <div class="mensagem mensagem--aviso" key={`${p.nome}${p.inicio}`}>
          <p>
            <strong>{p.nome} está chegando</strong>: {periodo(p.inicio, p.fim)}.
          </p>
          <ul>
            {p.casas.map((c) => (
              <li key={c.casaId}>
                {c.casaNome}: {plural(c.noitesLivres, "noite livre", "noites livres")} ·{" "}
                <LinkAdmin para={`/admin/casas/${c.casaId}`}>preços</LinkAdmin>
              </li>
            ))}
          </ul>
          <LinkAdmin para="/admin/bloqueios">Bloquear datas</LinkAdmin>
        </div>
      ))}
      {periodos === null && <p class="campo__ajuda">Não conseguimos verificar os períodos movimentados.</p>}

      <Secao titulo="Para resolver" bloco={painel.pendencias} aoTentar={aoTentar}>
        {(dados) => <ParaResolver dados={dados} />}
      </Secao>
      <Secao titulo="Casas hoje" bloco={painel.casasHoje} aoTentar={aoTentar}>
        {(casas) => <CasasHoje casas={casas} />}
      </Secao>
      <Secao titulo="Próximas locações" bloco={painel.proximas} aoTentar={aoTentar}>
        {(locacoes) => <Proximas locacoes={locacoes} />}
      </Secao>
      <Secao titulo="Mês atual" bloco={painel.mesAtual} aoTentar={aoTentar}>
        {(mes) => (
          <>
            <ul>
              {mes.casas.map((c) => (
                <li key={c.casaId}>
                  {c.casaNome}: {c.noitesOcupadas} de {c.noitesDoMes} noites alugadas ({Math.round((c.noitesOcupadas / c.noitesDoMes) * 100)}%)
                </li>
              ))}
            </ul>
            <p>
              Valor combinado das reservas que começam neste mês: <strong>{formatarMoeda(mes.totalCombinadoCentavos)}</strong>
            </p>
          </>
        )}
      </Secao>
      <Secao titulo="Procura por data" bloco={painel.procura} aoTentar={aoTentar}>
        {(procura) => <ProcuraPorData procura={procura} casas={painel.casas} />}
      </Secao>
    </>
  );
}

export function TelaDePainel() {
  const { cliente } = useAdmin();
  const { estado, tentarNovamente } = useRecurso(() => cliente.obterPainel(), [cliente]);
  return (
    <section aria-labelledby="titulo-painel">
      <div class="admin-titulo">
        <h1 id="titulo-painel">Início</h1>
      </div>
      {estado.situacao === "carregando" && <Carregando />}
      {estado.situacao === "erro" && <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />}
      {estado.situacao === "ok" && <Conteudo painel={estado.dados} aoTentar={tentarNovamente} />}
    </section>
  );
}
