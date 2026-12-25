/**
 * Fila de espera do backoffice (UC-A17): quem aguarda cada período já reservado por outra pessoa.
 * Remover é idempotente. Não há aviso por e-mail nesta fase: quem espera acompanha pela página.
 */
import { formatarDataPtBr } from "@recanto/shared/datas";
import { useState } from "preact/hooks";

import type { EntradaDaFilaDoAdmin } from "../../lib/admin/apiAdmin";
import { linkParaFalarComQuemEspera } from "../../lib/admin/reservasAdmin";
import { useRecurso } from "../../lib/useRecurso";

import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";

function Linha({
  entrada,
  posicao,
  aoRemover,
}: {
  entrada: EntradaDaFilaDoAdmin;
  posicao: number;
  aoRemover: () => void;
}) {
  const { cliente } = useAdmin();
  const [confirmando, definirConfirmando] = useState(false);
  const [ocupado, definirOcupado] = useState(false);
  const [falha, definirFalha] = useState<unknown>();
  const link = linkParaFalarComQuemEspera(entrada);

  async function remover(): Promise<void> {
    definirOcupado(true);
    definirFalha(undefined);
    try {
      await cliente.removerDaFila(entrada.esperaId);
      aoRemover();
    } catch (erro) {
      definirFalha(erro);
      definirOcupado(false);
    }
  }

  return (
    <li class="admin-cartao">
      <div class="admin-cartao__topo">
        <strong>{entrada.casaNome}</strong>
        {entrada.precisaAvisar ? (
          <span class="etiqueta etiqueta--alerta">Avisar</span>
        ) : (
          <span class="etiqueta">{posicao}º da fila</span>
        )}
      </div>
      {entrada.precisaAvisar && (
        <p class="mensagem" role="status">
          Estas datas foram confirmadas para outra pessoa.{" "}
          <strong>
            Avise {entrada.hospede.nome.split(" ")[0]} pelo WhatsApp
          </strong>{" "}
          e depois marque como avisado.
        </p>
      )}
      <p>
        {formatarDataPtBr(entrada.checkin)} a{" "}
        {formatarDataPtBr(entrada.checkout)} · {entrada.hospedes}{" "}
        {entrada.hospedes === 1 ? "hóspede" : "hóspedes"}
      </p>
      <p>
        {entrada.hospede.nome} · {entrada.hospede.telefone}
        {link !== undefined && (
          <>
            {" "}
            <a href={link} target="_blank" rel="noopener noreferrer">
              Falar no WhatsApp
            </a>
          </>
        )}
      </p>
      {!confirmando ? (
        <button
          type="button"
          class="botao botao--contorno botao--pequeno"
          onClick={() => definirConfirmando(true)}
        >
          {entrada.precisaAvisar ? "Já avisei" : "Remover da fila"}
        </button>
      ) : (
        <div
          class="confirmar-exclusao"
          role="group"
          aria-label="Confirmar remoção da fila"
        >
          <p>
            {entrada.precisaAvisar ? (
              <>
                Você já avisou <strong>{entrada.hospede.nome}</strong>? Ela sai
                da fila.
              </>
            ) : (
              <>
                Remover <strong>{entrada.hospede.nome}</strong> da fila? A
                pessoa não é avisada: avise pelo WhatsApp.
              </>
            )}
          </p>
          <div class="confirmar-exclusao__botoes">
            <button
              type="button"
              class="botao botao--perigo botao--pequeno"
              disabled={ocupado}
              onClick={() => void remover()}
            >
              {ocupado
                ? "Salvando…"
                : entrada.precisaAvisar
                  ? "Sim, já avisei"
                  : "Remover"}
            </button>
            <button
              type="button"
              class="botao botao--contorno botao--pequeno"
              disabled={ocupado}
              onClick={() => definirConfirmando(false)}
            >
              Voltar
            </button>
          </div>
        </div>
      )}
      <div aria-live="polite">
        {falha !== undefined && (
          <Erro erro={falha} aoTentarNovamente={() => void remover()} />
        )}
      </div>
    </li>
  );
}

function Conteudo({ inicial }: { inicial: EntradaDaFilaDoAdmin[] }) {
  const [fila, definirFila] = useState(inicial);

  if (fila.length === 0)
    return (
      <p class="mensagem" role="status">
        Ninguém na fila de espera.
      </p>
    );

  // A posição é por casa e período: conta só quem chegou antes na mesma casa.
  const posicaoDe = (entrada: EntradaDaFilaDoAdmin): number =>
    fila.filter(
      (e) =>
        !e.precisaAvisar &&
        e.casaId === entrada.casaId &&
        e.criadoEm < entrada.criadoEm,
    ).length + 1;

  // Quem precisa ser avisado vem primeiro: é a única coisa urgente da tela.
  const ordenada = [...fila].sort(
    (a, b) => Number(b.precisaAvisar) - Number(a.precisaAvisar),
  );
  const paraAvisar = fila.filter((e) => e.precisaAvisar).length;

  return (
    <>
      {paraAvisar > 0 && (
        <p class="mensagem" role="status">
          <strong>
            {paraAvisar}{" "}
            {paraAvisar === 1 ? "pessoa precisa" : "pessoas precisam"} ser
            avisada{paraAvisar === 1 ? "" : "s"}
          </strong>
          : as datas foram confirmadas para outra pessoa. Avise pelo WhatsApp e
          marque "Já avisei".
        </p>
      )}
      <ul class="admin-lista">
        {ordenada.map((entrada) => (
          <Linha
            key={entrada.esperaId}
            entrada={entrada}
            posicao={posicaoDe(entrada)}
            aoRemover={() =>
              definirFila((atuais) =>
                atuais.filter((e) => e.esperaId !== entrada.esperaId),
              )
            }
          />
        ))}
      </ul>
    </>
  );
}

export function TelaDaFila() {
  const { cliente } = useAdmin();
  const { estado, tentarNovamente } = useRecurso(
    () => cliente.listarFila(),
    [cliente],
  );

  return (
    <section aria-labelledby="titulo-fila-admin">
      <div class="admin-titulo">
        <h1 id="titulo-fila-admin">Fila de espera</h1>
      </div>
      <p class="campo__ajuda">
        Pessoas que querem datas já reservadas por outra pessoa. Se a reserva
        cair, a primeira da fila é promovida.
      </p>
      {estado.situacao === "carregando" && <Carregando />}
      {estado.situacao === "erro" && (
        <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />
      )}
      {estado.situacao === "ok" && <Conteudo inicial={estado.dados} />}
    </section>
  );
}
