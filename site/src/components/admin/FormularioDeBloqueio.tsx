/**
 * Formulário de novo bloqueio (UC-A05). Mostra, antes de enviar, quantas noites serão bloqueadas e
 * quais são (a defesa contra confundir fim inclusivo com check-out). O conflito com reserva só o
 * servidor conhece: volta como 409 e a tela nomeia o que ocupa cada noite. Um bloqueio é criado por
 * casa (A2), e o que não deu certo continua no formulário, com os dados preservados (E8).
 */
import type { ResumoAdminDaCasa } from "@recanto/shared";
import { hojeEmSaoPaulo } from "@recanto/shared/datas";
import { useMemo, useRef, useState } from "preact/hooks";

import type { BloqueioCriado } from "../../lib/admin/apiAdmin";
import {
  analisarBloqueio,
  enviarBloqueios,
  formularioDeBloqueioVazio,
  podeIgnorarNoitesBloqueadas,
  resumoDasNoites,
  textoDeNoites,
  textoDoConflito,
  type CampoDeBloqueio,
  type FormularioDeBloqueio,
  type ResultadoPorCasa,
} from "../../lib/admin/formularioBloqueio";

import { CampoDeTexto, idDoCampo } from "./CamposDoFormulario";
import { useAdmin } from "./contexto";
import { Erro } from "./Estados";

/** Mais que isso e a lista de conflitos vira ruído: o resto vem em "e mais N". */
const MAX_CONFLITOS_VISIVEIS = 8;

const ORDEM_DOS_CAMPOS: CampoDeBloqueio[] = ["casaIds", "inicio", "fim", "motivo"];
const ID_DAS_CASAS = "bloqueio-casas";

/** O id do que recebe o foco quando o campo tem erro: as casas não têm um campo só. */
const idParaFoco = (campo: CampoDeBloqueio): string =>
  campo === "casaIds" ? ID_DAS_CASAS : idDoCampo(`bloqueio.${campo}`);

export function FormularioDeBloqueio({
  casas,
  aoCriar,
  aoFechar,
}: {
  casas: ResumoAdminDaCasa[];
  /** Chamado a cada envio com o que deu certo (pode ser só parte das casas). */
  aoCriar: (criados: BloqueioCriado[]) => void;
  aoFechar: () => void;
}) {
  const { cliente } = useAdmin();
  const hoje = useMemo(() => hojeEmSaoPaulo(new Date()), []);
  // Com uma casa só, escolher entre uma não é escolha.
  const [formulario, definirFormulario] = useState<FormularioDeBloqueio>(() =>
    formularioDeBloqueioVazio(casas.length === 1 ? casas.map((casa) => casa.casaId) : []),
  );
  const [tentouEnviar, definirTentouEnviar] = useState(false);
  const [enviando, definirEnviando] = useState(false);
  const [resultados, definirResultados] = useState<ResultadoPorCasa[]>([]);
  const emEnvio = useRef(false);

  const analise = analisarBloqueio(formulario, hoje);
  const nomeDaCasa = (casaId: string): string => casas.find((casa) => casa.casaId === casaId)?.nome ?? "Casa";
  const mensagemDe = (campo: CampoDeBloqueio): string | undefined =>
    analise.erros[campo] ?? (tentouEnviar ? analise.faltando[campo] : undefined);

  const alterar = (parcial: Partial<FormularioDeBloqueio>): void => {
    // Mexer no formulário invalida o resultado anterior: ele falava de outro período.
    definirResultados([]);
    definirFormulario((atual) => ({ ...atual, ...parcial }));
  };

  const alternarCasa = (casaId: string, marcada: boolean): void =>
    definirFormulario((atual) => ({
      ...atual,
      casaIds: marcada
        ? casas.map((casa) => casa.casaId).filter((id) => id === casaId || atual.casaIds.includes(id))
        : atual.casaIds.filter((id) => id !== casaId),
    }));

  async function enviar(casaIds: string[], ignorarNoitesBloqueadas: boolean): Promise<void> {
    // O botão já fica desligado enquanto envia; isto cobre um Enter repetido no campo.
    if (emEnvio.current) return;
    emEnvio.current = true;
    definirEnviando(true);
    try {
      const enviados = await enviarBloqueios(
        (casaId, dados) => cliente.criarBloqueio(casaId, dados),
        casaIds,
        {
          inicio: formulario.inicio,
          fim: formulario.fim,
          motivo: formulario.motivo.trim(),
          ...(ignorarNoitesBloqueadas ? { ignorarNoitesBloqueadas: true } : {}),
        },
      );
      const criados = enviados.flatMap((resultado) => (resultado.estado === "criado" ? [resultado.bloqueio] : []));
      if (criados.length > 0) aoCriar(criados);

      // O que falhou antes em outras casas (e não foi reenviado agora) continua valendo.
      const pendentes = [
        ...resultados.filter((anterior) => !casaIds.includes(anterior.casaId)),
        ...enviados.filter((resultado) => resultado.estado !== "criado"),
      ];
      const criadosIds = new Set(criados.map((criado) => criado.casaId));
      const aindaEscolhidas = formulario.casaIds.filter((id) => !criadosIds.has(id));
      if (aindaEscolhidas.length === 0) {
        aoFechar();
        return;
      }
      // Só o que falhou continua escolhido: reenviar não repete o que já foi criado.
      definirFormulario((atual) => ({ ...atual, casaIds: atual.casaIds.filter((id) => !criadosIds.has(id)) }));
      definirResultados(pendentes);
    } finally {
      emEnvio.current = false;
      definirEnviando(false);
    }
  }

  function aoEnviar(): void {
    definirTentouEnviar(true);
    if (!analise.podeEnviar) {
      const primeiro = ORDEM_DOS_CAMPOS.find((campo) => analise.erros[campo] ?? analise.faltando[campo]);
      if (primeiro !== undefined) {
        const alvo = document.getElementById(idParaFoco(primeiro));
        // O grupo de casas não recebe foco: leva ao primeiro checkbox dele.
        (primeiro === "casaIds" ? alvo?.querySelector("input") : alvo)?.focus();
      }
      return;
    }
    void enviar(formulario.casaIds, false);
  }

  return (
    <form
      class="formulario-bloqueio"
      noValidate
      aria-labelledby="titulo-novo-bloqueio"
      onSubmit={(evento) => {
        evento.preventDefault();
        aoEnviar();
      }}
    >
      <h2 id="titulo-novo-bloqueio">Novo bloqueio</h2>

      <fieldset
        class="campo"
        id={ID_DAS_CASAS}
        aria-describedby={mensagemDe("casaIds") === undefined ? undefined : `${ID_DAS_CASAS}-erro`}
      >
        <legend class="campo__rotulo">
          Casa<span aria-hidden="true"> *</span>
        </legend>
        {casas.length > 1 && (
          <label class="campo__marcar">
            <input
              id="bloqueio-todas-as-casas"
              type="checkbox"
              checked={formulario.casaIds.length === casas.length}
              onChange={(evento) =>
                alterar({ casaIds: evento.currentTarget.checked ? casas.map((casa) => casa.casaId) : [] })
              }
            />
            <span>Todas as casas</span>
          </label>
        )}
        {casas.map((casa) => (
          <label class="campo__marcar" key={casa.casaId}>
            <input
              id={`bloqueio-casa-${casa.casaId}`}
              type="checkbox"
              checked={formulario.casaIds.includes(casa.casaId)}
              onChange={(evento) => {
                definirResultados([]);
                alternarCasa(casa.casaId, evento.currentTarget.checked);
              }}
            />
            <span>{casa.nome}</span>
          </label>
        ))}
        {mensagemDe("casaIds") !== undefined && (
          <p class="campo__erro" id={`${ID_DAS_CASAS}-erro`}>
            {mensagemDe("casaIds")}
          </p>
        )}
      </fieldset>

      <div class="campos-em-linha">
        <CampoDeTexto
          chave="bloqueio.inicio"
          rotulo="De"
          tipo="date"
          obrigatorio
          valor={formulario.inicio}
          erro={mensagemDe("inicio")}
          aoMudar={(inicio) => alterar({ inicio })}
        />
        <CampoDeTexto
          chave="bloqueio.fim"
          rotulo="Até"
          tipo="date"
          obrigatorio
          ajuda="O último dia também fica bloqueado."
          valor={formulario.fim}
          erro={mensagemDe("fim")}
          aoMudar={(fim) => alterar({ fim })}
        />
      </div>

      <div aria-live="polite" class="formulario-bloqueio__previa">
        {analise.noites.length > 0 && (
          <p>
            → <strong>{textoDeNoites(analise.noites.length)}</strong> bloqueadas ({resumoDasNoites(analise.noites)})
          </p>
        )}
        {analise.noites.length > 0 && analise.noPassado && (
          <p class="mensagem mensagem--aviso">Este período começa em uma data que já passou.</p>
        )}
      </div>

      <CampoDeTexto
        chave="bloqueio.motivo"
        rotulo="Motivo"
        obrigatorio
        ajuda="Uso interno: não aparece no site."
        valor={formulario.motivo}
        erro={mensagemDe("motivo")}
        aoMudar={(motivo) => alterar({ motivo })}
      />

      <div aria-live="polite">
        {resultados.map((resultado) => (
          <ResultadoDaCasa
            key={resultado.casaId}
            resultado={resultado}
            nomeDaCasa={nomeDaCasa(resultado.casaId)}
            totalNoites={analise.noites.length}
            ocupado={enviando}
            aoIgnorarBloqueadas={() => void enviar([resultado.casaId], true)}
            aoTentarNovamente={() => void enviar(formulario.casaIds, false)}
          />
        ))}
      </div>

      <div class="formulario-bloqueio__botoes">
        <button type="submit" class="botao" disabled={enviando}>
          {enviando ? "Bloqueando…" : "Bloquear"}
        </button>
        <button type="button" class="botao botao--contorno" onClick={aoFechar} disabled={enviando}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function ResultadoDaCasa({
  resultado,
  nomeDaCasa,
  totalNoites,
  ocupado,
  aoIgnorarBloqueadas,
  aoTentarNovamente,
}: {
  resultado: ResultadoPorCasa;
  nomeDaCasa: string;
  totalNoites: number;
  ocupado: boolean;
  aoIgnorarBloqueadas: () => void;
  aoTentarNovamente: () => void;
}) {
  switch (resultado.estado) {
    case "conflito": {
      const visiveis = resultado.conflitos.slice(0, MAX_CONFLITOS_VISIVEIS);
      const restantes = resultado.conflitos.length - visiveis.length;
      return (
        <div class="mensagem mensagem--erro" role="alert">
          <p>
            <strong>{nomeDaCasa}:</strong> {resultado.mensagem}
          </p>
          {visiveis.length > 0 && (
            <ul>
              {visiveis.map((conflito) => (
                <li key={`${conflito.data}-${conflito.tipo}`}>{textoDoConflito(conflito)}</li>
              ))}
              {restantes > 0 && <li>e mais {restantes === 1 ? "1 noite" : `${String(restantes)} noites`}</li>}
            </ul>
          )}
          {podeIgnorarNoitesBloqueadas(resultado.conflitos, totalNoites) && (
            <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado} onClick={aoIgnorarBloqueadas}>
              Bloquear só as noites livres
            </button>
          )}
        </div>
      );
    }
    case "erro":
      return (
        <div>
          <p>
            <strong>{nomeDaCasa}</strong>
          </p>
          <Erro erro={resultado.erro} aoTentarNovamente={aoTentarNovamente} />
        </div>
      );
    case "nao-enviada":
      return (
        <p class="mensagem mensagem--aviso">
          <strong>{nomeDaCasa}:</strong> não foi enviada. Tente novamente.
        </p>
      );
    case "criado":
      return null;
  }
}
