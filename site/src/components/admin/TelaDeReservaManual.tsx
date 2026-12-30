/**
 * Nova reserva e edição (UC-A11): o admin lança uma locação fechada por fora. Sem e-mail nesta
 * fase. O que foi digitado continua na tela quando o envio falha.
 */
import { formatarMoeda } from "@recanto/shared/formato";
import { CANAIS_DE_VENDA } from "@recanto/shared/reserva-manual";
import type { ResumoAdminDaCasa } from "@recanto/shared";
import { useState } from "preact/hooks";

import { ErroAdmin, type ConflitoDeBloqueio, type ReservaDoAdmin, type ResultadoDaGravacaoDeReserva } from "../../lib/admin/apiAdmin";
import { textoDoConflito } from "../../lib/admin/formularioBloqueio";
import {
  ROTULO_DO_CANAL,
  analisarReserva,
  formularioDaReserva,
  formularioDeReservaVazio,
  valorDeTabela,
  type CampoDeReserva,
  type FormularioDeReserva,
} from "../../lib/admin/formularioReserva";
import { useRecurso } from "../../lib/useRecurso";

import { CampoDeAreaDeTexto, CampoDeEscolha, CampoDeTexto, CampoSimNao, idDoCampo } from "./CamposDoFormulario";
import { useAdmin } from "./contexto";
import { Carregando, Erro } from "./Estados";
import { LinkAdmin } from "./LinkAdmin";

/** Os conflitos que vêm no `409`, para o admin ver o que ocupa cada noite. */
function conflitosDoErro(erro: unknown): ConflitoDeBloqueio[] {
  if (!(erro instanceof ErroAdmin)) return [];
  const conflitos = erro.corpo?.detalhes?.["conflitos"];
  return Array.isArray(conflitos) ? (conflitos as ConflitoDeBloqueio[]) : [];
}

function Formulario({ casas, reserva }: { casas: ResumoAdminDaCasa[]; reserva: ReservaDoAdmin | undefined }) {
  const { cliente } = useAdmin();
  const [form, definirForm] = useState<FormularioDeReserva>(() =>
    reserva === undefined ? formularioDeReservaVazio(casas.length === 1 ? (casas[0]?.casaId ?? "") : "") : formularioDaReserva(reserva),
  );
  const [tentou, definirTentou] = useState(false);
  const [enviando, definirEnviando] = useState(false);
  const [falha, definirFalha] = useState<unknown>();
  const [salva, definirSalva] = useState<ResultadoDaGravacaoDeReserva>();

  const precos = useRecurso(
    async () => (form.casaId === "" ? undefined : await cliente.obterPrecos(form.casaId)),
    [cliente, form.casaId],
  );
  const tabela = valorDeTabela(form, precos.estado.situacao === "ok" ? precos.estado.dados : undefined);
  const analise = analisarReserva(form);
  const erroDe = (campo: CampoDeReserva): string | undefined => (tentou && !analise.ok ? analise.erros[campo] : undefined);
  const alterar = (parcial: Partial<FormularioDeReserva>): void => {
    definirFalha(undefined);
    definirForm((atual) => ({ ...atual, ...parcial }));
  };

  async function enviar(): Promise<void> {
    definirTentou(true);
    if (!analise.ok) {
      const primeiro = Object.keys(analise.erros)[0];
      if (primeiro !== undefined) document.getElementById(idDoCampo(`reserva.${primeiro}`))?.focus();
      return;
    }
    definirEnviando(true);
    definirFalha(undefined);
    try {
      definirSalva(
        reserva === undefined
          ? await cliente.criarReserva(analise.entrada)
          : await cliente.editarReserva(reserva.reservaId, { ...analise.entrada, versao: reserva.versao ?? 0 }),
      );
    } catch (erro) {
      definirFalha(erro);
    } finally {
      definirEnviando(false);
    }
  }

  if (salva !== undefined) {
    return (
      <div class="mensagem" role="status">
        <p>
          <strong>{reserva === undefined ? "Reserva criada." : "Reserva atualizada."}</strong> Nenhum e-mail é enviado: avise o
          hóspede pelo WhatsApp.
        </p>
        {salva.filaParaAvisar > 0 && (
          <p>
            {salva.filaParaAvisar === 1 ? "1 pessoa estava" : `${String(salva.filaParaAvisar)} pessoas estavam`} na fila destas
            datas. <LinkAdmin para="/admin/fila">Ver a fila e avisar</LinkAdmin>
          </p>
        )}
        <p>
          <LinkAdmin para="/admin/reservas">Voltar às reservas</LinkAdmin>
        </p>
      </div>
    );
  }

  const conflitos = conflitosDoErro(falha);

  return (
    <form
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        void enviar();
      }}
    >
      {reserva === undefined ? (
        <CampoDeEscolha
          chave="reserva.casaId"
          rotulo="Casa"
          valor={form.casaId}
          opcoes={[{ valor: "", rotulo: "Escolha a casa" }, ...casas.map((c) => ({ valor: c.casaId, rotulo: c.nome }))]}
          erro={erroDe("casaId")}
          aoMudar={(casaId) => alterar({ casaId })}
        />
      ) : (
        <p>
          <strong>{reserva.casaNome}</strong> (para mudar de casa, cancele e crie outra reserva)
        </p>
      )}

      <div class="campos-em-linha">
        <CampoDeTexto chave="reserva.checkin" rotulo="Entrada" tipo="date" obrigatorio valor={form.checkin} erro={erroDe("checkin")} aoMudar={(checkin) => alterar({ checkin })} />
        <CampoDeTexto chave="reserva.checkout" rotulo="Saída" tipo="date" obrigatorio valor={form.checkout} erro={erroDe("checkout")} aoMudar={(checkout) => alterar({ checkout })} />
      </div>
      <CampoDeTexto chave="reserva.hospedes" rotulo="Hóspedes" modo="numeric" obrigatorio valor={form.hospedes} erro={erroDe("hospedes")} aoMudar={(hospedes) => alterar({ hospedes })} />

      <div aria-live="polite">
        {tabela !== undefined &&
          ("aviso" in tabela ? (
            <p class="mensagem mensagem--aviso">{tabela.aviso}</p>
          ) : (
            <p>
              {tabela.noites === 1 ? "1 noite" : `${String(tabela.noites)} noites`} · Pela tabela:{" "}
              <strong>{formatarMoeda(tabela.totalCentavos)}</strong>
            </p>
          ))}
      </div>
      <CampoSimNao chave="reserva.valorDiferente" rotulo="Valor combinado diferente da tabela" valor={form.valorDiferente} aoMudar={(valorDiferente) => alterar({ valorDiferente })} />
      {form.valorDiferente && (
        <CampoDeTexto chave="reserva.valorCombinado" rotulo="Valor combinado" prefixo="R$" modo="decimal" valor={form.valorCombinado} erro={erroDe("valorCombinado")} aoMudar={(valorCombinado) => alterar({ valorCombinado })} />
      )}

      <CampoDeTexto chave="reserva.nome" rotulo="Nome do hóspede" obrigatorio valor={form.nome} erro={erroDe("nome")} aoMudar={(nome) => alterar({ nome })} />
      <CampoDeTexto chave="reserva.telefone" rotulo="WhatsApp" ajuda="Informe telefone ou e-mail." valor={form.telefone} erro={erroDe("telefone")} aoMudar={(telefone) => alterar({ telefone })} />
      <CampoDeTexto chave="reserva.email" rotulo="E-mail" valor={form.email} erro={erroDe("email")} aoMudar={(email) => alterar({ email })} />
      <CampoDeEscolha chave="reserva.canal" rotulo="Veio por" valor={form.canal} opcoes={CANAIS_DE_VENDA.map((c) => ({ valor: c, rotulo: ROTULO_DO_CANAL[c] }))} aoMudar={(canal) => alterar({ canal })} />
      <CampoDeAreaDeTexto chave="reserva.observacao" rotulo="Observação (só você vê)" linhas={3} valor={form.observacao} erro={erroDe("observacao")} aoMudar={(observacao) => alterar({ observacao })} />

      <div aria-live="polite">
        {falha !== undefined && <Erro erro={falha} aoTentarNovamente={() => void enviar()} />}
        {conflitos.length > 0 && (
          <ul>
            {conflitos.slice(0, 8).map((c) => (
              <li key={c.data}>{textoDoConflito(c)}</li>
            ))}
          </ul>
        )}
      </div>

      <div class="formulario-bloqueio__botoes">
        <button type="submit" class="botao" disabled={enviando}>
          {enviando ? "Salvando…" : reserva === undefined ? "Criar reserva confirmada" : "Salvar alterações"}
        </button>
        <LinkAdmin para="/admin/reservas">Cancelar</LinkAdmin>
      </div>
    </form>
  );
}

export function TelaDeReservaManual({ reservaId }: { reservaId?: string }) {
  const { cliente } = useAdmin();
  const { estado, tentarNovamente } = useRecurso(
    async () => {
      const [casas, reserva] = await Promise.all([
        cliente.listarCasas(),
        reservaId === undefined ? Promise.resolve(undefined) : cliente.obterReserva(reservaId),
      ]);
      return { casas, reserva };
    },
    [cliente, reservaId],
  );

  return (
    <section aria-labelledby="titulo-reserva-manual">
      <div class="admin-titulo">
        <h1 id="titulo-reserva-manual">{reservaId === undefined ? "Nova reserva" : "Editar reserva"}</h1>
      </div>
      {estado.situacao === "carregando" && <Carregando />}
      {estado.situacao === "erro" && <Erro erro={estado.erro} aoTentarNovamente={tentarNovamente} />}
      {estado.situacao === "ok" &&
        (estado.dados.casas.length === 0 ? (
          <p class="mensagem">
            Cadastre uma casa antes de lançar reservas. <LinkAdmin para="/admin/casas">Ir para as casas</LinkAdmin>
          </p>
        ) : (
          <Formulario casas={estado.dados.casas} reserva={estado.dados.reserva} />
        ))}
    </section>
  );
}
