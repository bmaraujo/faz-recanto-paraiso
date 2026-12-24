/** Lista editável de temporadas ou feriados de uma casa (UC-A04, A1). Nada é gravado até o admin salvar a aba. */
import {
  periodoVazio,
  type ErrosDoFormularioPrecos,
  type PeriodoDoFormulario,
  type TipoDePeriodo,
} from "../../lib/admin/formularioPrecos";

import { CampoDeTexto } from "./CamposDoFormulario";

/** Mesmo espírito do limite de camas: a tela não cresce sem fim. */
const MAXIMO_DE_PERIODOS = 50;

const TEXTOS: Record<TipoDePeriodo, { titulo: string; singular: string; vazio: string; ajuda: string }> = {
  temporadas: {
    titulo: "Temporadas",
    singular: "temporada",
    vazio: "Nenhuma temporada. Use para férias, alta e baixa estação.",
    ajuda: "Vale para as noites do período, do início ao fim, inclusive.",
  },
  feriados: {
    titulo: "Feriados",
    singular: "feriado",
    vazio: "Nenhum feriado. Feriado vale mais que temporada quando os dois coincidem.",
    ajuda: "As datas se referem às NOITES: de 29/12 a 02/01 inclui a noite de 02/01.",
  },
};

export function EditorDePeriodos({
  tipo,
  periodos,
  erros,
  aoMudar,
}: {
  tipo: TipoDePeriodo;
  periodos: PeriodoDoFormulario[];
  erros: ErrosDoFormularioPrecos;
  /** Recebe uma função, não a lista nova: quem chama aplica sobre o estado mais recente (ver `AbaDePrecos`). */
  aoMudar: (derivar: (atuais: PeriodoDoFormulario[]) => PeriodoDoFormulario[]) => void;
}) {
  const textos = TEXTOS[tipo];
  const alterar = (indice: number, parcial: Partial<PeriodoDoFormulario>): void =>
    aoMudar((atuais) => atuais.map((periodo, i) => (i === indice ? { ...periodo, ...parcial } : periodo)));

  return (
    <fieldset class="lista-editavel">
      <legend>{textos.titulo}</legend>
      <p class="campo__ajuda">{textos.ajuda}</p>
      {periodos.length === 0 && <p class="campo__ajuda">{textos.vazio}</p>}
      {periodos.map((periodo, indice) => {
        const campo = (nome: string): string => `${tipo}.${String(indice)}.${nome}`;
        return (
          <div class="lista-editavel__linha lista-editavel__linha--periodo" key={periodo.id}>
            <CampoDeTexto chave={campo("nome")} rotulo="Nome" valor={periodo.nome} aoMudar={(nome) => alterar(indice, { nome })} erro={erros[campo("nome")]} />
            <CampoDeTexto chave={campo("inicio")} rotulo="Início" tipo="date" valor={periodo.inicio} aoMudar={(inicio) => alterar(indice, { inicio })} erro={erros[campo("inicio")]} />
            <CampoDeTexto chave={campo("fim")} rotulo="Fim" tipo="date" valor={periodo.fim} aoMudar={(fim) => alterar(indice, { fim })} erro={erros[campo("fim")]} />
            <CampoDeTexto chave={campo("diaria")} rotulo="Diária" prefixo="R$" modo="decimal" valor={periodo.diaria} aoMudar={(diaria) => alterar(indice, { diaria })} erro={erros[campo("diaria")]} />
            <CampoDeTexto chave={campo("minNoites")} rotulo="Mínimo de noites" modo="numeric" valor={periodo.minNoites} aoMudar={(minNoites) => alterar(indice, { minNoites })} erro={erros[campo("minNoites")]} />
            <button
              type="button"
              class="botao botao--contorno botao--pequeno"
              aria-label={`Remover ${textos.singular} ${periodo.nome === "" ? String(indice + 1) : periodo.nome}`}
              onClick={() => aoMudar((atuais) => atuais.filter((_, i) => i !== indice))}
            >
              Remover
            </button>
          </div>
        );
      })}
      <button
        type="button"
        class="botao botao--contorno botao--pequeno"
        disabled={periodos.length >= MAXIMO_DE_PERIODOS}
        onClick={() => aoMudar((atuais) => [...atuais, periodoVazio()])}
      >
        Adicionar {textos.singular}
      </button>
    </fieldset>
  );
}
