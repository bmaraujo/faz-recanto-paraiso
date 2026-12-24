/**
 * Campos de formulário do backoffice. Todos seguem o mesmo contrato de acessibilidade: rótulo
 * ligado ao campo, ajuda e erro ligados por `aria-describedby`, `aria-invalid` quando há erro.
 * O `id` sai do caminho do campo na API, para a tela poder levar o foco ao primeiro erro.
 */
import type { ComponentChildren } from "preact";

/** `localizacao.mapaEmbedUrl` → `campo-localizacao-mapaEmbedUrl`. */
export const idDoCampo = (chave: string): string => `campo-${chave.replace(/\./g, "-")}`;

interface PropsBase {
  chave: string;
  rotulo: string;
  erro?: string | undefined;
  ajuda?: string;
  obrigatorio?: boolean;
  desabilitado?: boolean;
}

function descritoPor(chave: string, ajuda: string | undefined, erro: string | undefined): string | undefined {
  const ids = [ajuda === undefined ? "" : `${idDoCampo(chave)}-ajuda`, erro === undefined ? "" : `${idDoCampo(chave)}-erro`];
  const juntos = ids.filter((id) => id !== "").join(" ");
  return juntos === "" ? undefined : juntos;
}

function Moldura({
  chave,
  rotulo,
  erro,
  ajuda,
  obrigatorio,
  children,
}: PropsBase & { children: ComponentChildren }) {
  return (
    <div class={erro === undefined ? "campo" : "campo campo--erro"}>
      <label class="campo__rotulo" for={idDoCampo(chave)}>
        {rotulo}
        {obrigatorio === true && <span aria-hidden="true"> *</span>}
      </label>
      {children}
      {ajuda !== undefined && (
        <p class="campo__ajuda" id={`${idDoCampo(chave)}-ajuda`}>
          {ajuda}
        </p>
      )}
      {erro !== undefined && (
        <p class="campo__erro" id={`${idDoCampo(chave)}-erro`}>
          {erro}
        </p>
      )}
    </div>
  );
}

export function CampoDeTexto(
  props: PropsBase & {
    valor: string;
    aoMudar: (valor: string) => void;
    /** Teclado do celular: números não precisam do teclado de letras. */
    modo?: "text" | "numeric" | "decimal" | "url";
    /** `date` abre o seletor de data do aparelho e entrega `AAAA-MM-DD`. */
    tipo?: "text" | "date";
    /** Texto fixo antes do campo (ex.: `R$`): o admin vê a unidade e nunca digita centavos sem querer. */
    prefixo?: string;
  },
) {
  const { chave, valor, aoMudar, erro, ajuda, obrigatorio, desabilitado, modo, tipo = "text", prefixo } = props;
  const controle = (
    <input
      id={idDoCampo(chave)}
      class="campo__controle"
      type={tipo}
      inputMode={tipo === "text" ? modo : undefined}
      value={valor}
      disabled={desabilitado}
      aria-required={obrigatorio === true ? "true" : undefined}
      aria-invalid={erro === undefined ? undefined : "true"}
      aria-describedby={descritoPor(chave, ajuda, erro)}
      autocomplete="off"
      onInput={(evento) => aoMudar(evento.currentTarget.value)}
    />
  );
  return (
    <Moldura {...props}>
      {prefixo === undefined ? (
        controle
      ) : (
        <div class="campo__com-prefixo">
          <span class="campo__prefixo" aria-hidden="true">
            {prefixo}
          </span>
          {controle}
        </div>
      )}
    </Moldura>
  );
}

export function CampoDeAreaDeTexto(
  props: PropsBase & { valor: string; aoMudar: (valor: string) => void; linhas?: number },
) {
  const { chave, valor, aoMudar, erro, ajuda, obrigatorio, desabilitado, linhas = 5 } = props;
  return (
    <Moldura {...props}>
      <textarea
        id={idDoCampo(chave)}
        class="campo__controle"
        rows={linhas}
        value={valor}
        disabled={desabilitado}
        aria-required={obrigatorio === true ? "true" : undefined}
        aria-invalid={erro === undefined ? undefined : "true"}
        aria-describedby={descritoPor(chave, ajuda, erro)}
        onInput={(evento) => aoMudar(evento.currentTarget.value)}
      />
    </Moldura>
  );
}

export function CampoSimNao({
  chave,
  rotulo,
  valor,
  aoMudar,
  ajuda,
}: {
  chave: string;
  rotulo: string;
  valor: boolean;
  aoMudar: (valor: boolean) => void;
  ajuda?: string;
}) {
  return (
    <div class="campo campo--marcar">
      <label class="campo__marcar">
        <input
          id={idDoCampo(chave)}
          type="checkbox"
          checked={valor}
          aria-describedby={ajuda === undefined ? undefined : `${idDoCampo(chave)}-ajuda`}
          onChange={(evento) => aoMudar(evento.currentTarget.checked)}
        />
        <span>{rotulo}</span>
      </label>
      {ajuda !== undefined && (
        <p class="campo__ajuda" id={`${idDoCampo(chave)}-ajuda`}>
          {ajuda}
        </p>
      )}
    </div>
  );
}

export function CampoDeEscolha<T extends string>({
  chave,
  rotulo,
  valor,
  opcoes,
  aoMudar,
  erro,
}: {
  chave: string;
  rotulo: string;
  valor: T;
  opcoes: readonly { valor: T; rotulo: string }[];
  aoMudar: (valor: T) => void;
  erro?: string | undefined;
}) {
  return (
    <Moldura chave={chave} rotulo={rotulo} erro={erro}>
      <select
        id={idDoCampo(chave)}
        class="campo__controle"
        value={valor}
        aria-invalid={erro === undefined ? undefined : "true"}
        aria-describedby={descritoPor(chave, undefined, erro)}
        onChange={(evento) => aoMudar(evento.currentTarget.value as T)}
      >
        {opcoes.map((opcao) => (
          <option key={opcao.valor} value={opcao.valor}>
            {opcao.rotulo}
          </option>
        ))}
      </select>
    </Moldura>
  );
}
