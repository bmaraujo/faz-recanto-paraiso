/** Os campos do formulário de casa que são listas: camas, distâncias e comodidades. */
import { TIPOS_CAMA } from "@recanto/shared/casas";
import { COMODIDADES } from "@recanto/shared/comodidades";
import type { ComodidadeCodigo, TipoCama } from "@recanto/shared";

import type { CamaDoFormulario, DistanciaDoFormulario, ErrosDoFormulario } from "../../lib/admin/formularioCasa";
import { ROTULO_COMODIDADE } from "../../lib/rotulos";

import { CampoDeEscolha, CampoDeTexto } from "./CamposDoFormulario";

const ROTULO_DO_TIPO_DE_CAMA: Record<TipoCama, string> = {
  CASAL: "Cama de casal",
  SOLTEIRO: "Cama de solteiro",
  BELICHE: "Beliche",
  REDE: "Rede",
};

const OPCOES_DE_CAMA = TIPOS_CAMA.map((tipo) => ({ valor: tipo, rotulo: ROTULO_DO_TIPO_DE_CAMA[tipo] }));

/** Mesmo teto do servidor (`camas`/`distancias` não têm limite próprio no contrato; é só para a tela não crescer sem fim). */
const MAXIMO_DE_LINHAS = 30;

export function EditorDeCamas({
  camas,
  erros,
  aoMudar,
}: {
  camas: CamaDoFormulario[];
  erros: ErrosDoFormulario;
  aoMudar: (camas: CamaDoFormulario[]) => void;
}) {
  const alterar = (indice: number, parcial: Partial<CamaDoFormulario>): void =>
    aoMudar(camas.map((cama, i) => (i === indice ? { ...cama, ...parcial } : cama)));

  return (
    <fieldset class="lista-editavel">
      <legend>Camas por ambiente</legend>
      {camas.length === 0 && <p class="campo__ajuda">Nenhuma cama cadastrada. Adicione por ambiente (suíte, quarto 2...).</p>}
      {camas.map((cama, indice) => (
        <div class="lista-editavel__linha" key={indice}>
          <CampoDeEscolha
            chave={`camas.${String(indice)}.tipo`}
            rotulo="Tipo"
            valor={cama.tipo}
            opcoes={OPCOES_DE_CAMA}
            aoMudar={(tipo) => alterar(indice, { tipo })}
            erro={erros[`camas.${String(indice)}.tipo`]}
          />
          <CampoDeTexto
            chave={`camas.${String(indice)}.quantidade`}
            rotulo="Quantidade"
            modo="numeric"
            valor={cama.quantidade}
            aoMudar={(quantidade) => alterar(indice, { quantidade })}
            erro={erros[`camas.${String(indice)}.quantidade`]}
          />
          <CampoDeTexto
            chave={`camas.${String(indice)}.ambiente`}
            rotulo="Ambiente"
            valor={cama.ambiente}
            aoMudar={(ambiente) => alterar(indice, { ambiente })}
            erro={erros[`camas.${String(indice)}.ambiente`]}
          />
          <button
            type="button"
            class="botao botao--contorno botao--pequeno lista-editavel__remover"
            onClick={() => aoMudar(camas.filter((_, i) => i !== indice))}
          >
            Remover<span class="visualmente-oculto"> cama {String(indice + 1)}</span>
          </button>
        </div>
      ))}
      <button
        type="button"
        class="botao botao--contorno botao--pequeno"
        disabled={camas.length >= MAXIMO_DE_LINHAS}
        onClick={() => aoMudar([...camas, { tipo: "CASAL", quantidade: "1", ambiente: "" }])}
      >
        Adicionar cama
      </button>
    </fieldset>
  );
}

export function EditorDeDistancias({
  distancias,
  erros,
  aoMudar,
}: {
  distancias: DistanciaDoFormulario[];
  erros: ErrosDoFormulario;
  aoMudar: (distancias: DistanciaDoFormulario[]) => void;
}) {
  const alterar = (indice: number, parcial: Partial<DistanciaDoFormulario>): void =>
    aoMudar(distancias.map((distancia, i) => (i === indice ? { ...distancia, ...parcial } : distancia)));

  return (
    <fieldset class="lista-editavel">
      <legend>Distâncias</legend>
      {distancias.length === 0 && <p class="campo__ajuda">Ex.: Centro da cidade, 12 km.</p>}
      {distancias.map((distancia, indice) => (
        <div class="lista-editavel__linha" key={indice}>
          <CampoDeTexto
            chave={`localizacao.distancias.${String(indice)}.referencia`}
            rotulo="Referência"
            valor={distancia.referencia}
            aoMudar={(referencia) => alterar(indice, { referencia })}
            erro={erros[`localizacao.distancias.${String(indice)}.referencia`]}
          />
          <CampoDeTexto
            chave={`localizacao.distancias.${String(indice)}.km`}
            rotulo="Distância (km)"
            modo="decimal"
            valor={distancia.km}
            aoMudar={(km) => alterar(indice, { km })}
            erro={erros[`localizacao.distancias.${String(indice)}.km`]}
          />
          <button
            type="button"
            class="botao botao--contorno botao--pequeno lista-editavel__remover"
            onClick={() => aoMudar(distancias.filter((_, i) => i !== indice))}
          >
            Remover<span class="visualmente-oculto"> distância {String(indice + 1)}</span>
          </button>
        </div>
      ))}
      <button
        type="button"
        class="botao botao--contorno botao--pequeno"
        disabled={distancias.length >= MAXIMO_DE_LINHAS}
        onClick={() => aoMudar([...distancias, { referencia: "", km: "" }])}
      >
        Adicionar distância
      </button>
    </fieldset>
  );
}

export function SeletorDeComodidades({
  selecionadas,
  aoMudar,
  erro,
}: {
  selecionadas: ComodidadeCodigo[];
  aoMudar: (comodidades: ComodidadeCodigo[]) => void;
  erro?: string | undefined;
}) {
  const alternar = (codigo: ComodidadeCodigo, marcada: boolean): void =>
    // Mantém a ordem da lista fechada, não a ordem dos cliques: o site mostra sempre igual.
    aoMudar(COMODIDADES.filter((c) => (c === codigo ? marcada : selecionadas.includes(c))));

  return (
    <fieldset class="comodidades">
      <legend>Comodidades da casa</legend>
      <div class="comodidades__grade">
        {COMODIDADES.map((codigo) => (
          <label class="campo__marcar" key={codigo}>
            <input
              type="checkbox"
              checked={selecionadas.includes(codigo)}
              onChange={(evento) => alternar(codigo, evento.currentTarget.checked)}
            />
            <span>{ROTULO_COMODIDADE[codigo]}</span>
          </label>
        ))}
      </div>
      {erro !== undefined && <p class="campo__erro">{erro}</p>}
    </fieldset>
  );
}
