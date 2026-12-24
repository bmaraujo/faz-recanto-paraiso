/** Uma foto já registrada: texto alternativo e legenda (salvos ao sair do campo), principal, ordem e exclusão. */
import type { Foto } from "@recanto/shared";
import { useState } from "preact/hooks";

import { TEXTO_ALTERNATIVO_AJUDA, TEXTO_ALTERNATIVO_EXEMPLO, TEXTO_ALTERNATIVO_ROTULO } from "./textosDeFoto";

interface Alteracao {
  textoAlternativo?: string;
  legenda?: string;
  principal?: boolean;
}

export function CartaoDeFoto({
  foto,
  primeira,
  ultima,
  aoEditar,
  aoMover,
  aoExcluir,
  mensagemDoErro,
}: {
  foto: Foto;
  primeira: boolean;
  ultima: boolean;
  aoEditar: (alteracao: Alteracao) => Promise<void>;
  aoMover: (passo: -1 | 1) => Promise<void>;
  aoExcluir: () => Promise<void>;
  mensagemDoErro: (erro: unknown) => string;
}) {
  const [texto, definirTexto] = useState(foto.textoAlternativo);
  const [legenda, definirLegenda] = useState(foto.legenda);
  const [ocupado, definirOcupado] = useState(false);
  const [falha, definirFalha] = useState<string | undefined>(undefined);
  const [avisoDoTexto, definirAvisoDoTexto] = useState<string | undefined>(undefined);
  const [excluindo, definirExcluindo] = useState(false);
  const idTexto = `foto-${foto.fotoId}-texto`;
  const idLegenda = `foto-${foto.fotoId}-legenda`;

  async function executar(acao: () => Promise<void>): Promise<void> {
    definirOcupado(true);
    definirFalha(undefined);
    try {
      await acao();
    } catch (erro) {
      definirFalha(mensagemDoErro(erro));
    } finally {
      definirOcupado(false);
    }
  }

  /** A5: grava ao sair do campo, e só se mudou. */
  function salvarTexto(): Promise<void> {
    const limpo = texto.trim();
    if (limpo === foto.textoAlternativo) return Promise.resolve();
    if (limpo === "") {
      // E7: o texto é obrigatório; o campo avisa e nada é enviado.
      definirAvisoDoTexto("Descreva a foto: este texto é obrigatório.");
      return Promise.resolve();
    }
    definirAvisoDoTexto(undefined);
    return executar(() => aoEditar({ textoAlternativo: limpo }));
  }

  function salvarLegenda(): Promise<void> {
    const limpa = legenda.trim();
    if (limpa === foto.legenda) return Promise.resolve();
    return executar(() => aoEditar({ legenda: limpa }));
  }

  return (
    <li class={foto.textoAlternativo.trim() === "" ? "foto-cartao foto-cartao--sem-texto" : "foto-cartao"}>
      <div class="foto-cartao__imagem">
        {/* A descrição está no campo ao lado: a imagem aqui seria lida duas vezes. */}
        <img src={`/${foto.chave}`} alt="" width={foto.largura} height={foto.altura} loading="lazy" decoding="async" />
        {foto.principal && <span class="foto-cartao__principal">★ Principal</span>}
      </div>

      <div class="campo">
        <label class="campo__rotulo" for={idTexto}>
          {TEXTO_ALTERNATIVO_ROTULO} *
        </label>
        <input
          id={idTexto}
          class="campo__controle"
          type="text"
          value={texto}
          disabled={ocupado}
          aria-required="true"
          aria-invalid={avisoDoTexto === undefined ? undefined : "true"}
          aria-describedby={`${idTexto}-ajuda`}
          onInput={(e) => definirTexto(e.currentTarget.value)}
          onBlur={() => void salvarTexto()}
        />
        <p class="campo__ajuda" id={`${idTexto}-ajuda`}>
          {TEXTO_ALTERNATIVO_AJUDA} {TEXTO_ALTERNATIVO_EXEMPLO}
        </p>
        {avisoDoTexto !== undefined && <p class="campo__erro">{avisoDoTexto}</p>}
      </div>

      <div class="campo">
        <label class="campo__rotulo" for={idLegenda}>
          Legenda (opcional)
        </label>
        <input id={idLegenda} class="campo__controle" type="text" value={legenda} disabled={ocupado} onInput={(e) => definirLegenda(e.currentTarget.value)} onBlur={() => void salvarLegenda()} />
      </div>

      <div class="foto-cartao__botoes">
        {!foto.principal && (
          <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado} onClick={() => void executar(() => aoEditar({ principal: true }))}>
            Tornar principal
          </button>
        )}
        <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado || primeira} onClick={() => void executar(() => aoMover(-1))}>
          Mover para antes
        </button>
        <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado || ultima} onClick={() => void executar(() => aoMover(1))}>
          Mover para depois
        </button>
        <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado} onClick={() => definirExcluindo(true)}>
          Excluir
        </button>
      </div>

      {excluindo && (
        <div class="confirmar-exclusao" role="group" aria-label="Confirmar exclusão da foto">
          <img src={`/${foto.chave}`} alt="" width="96" height={Math.round((96 * foto.altura) / foto.largura)} />
          <p>Excluir esta foto? Ela sai da casa e do armazenamento, e não dá para desfazer.</p>
          <div class="confirmar-exclusao__botoes">
            <button type="button" class="botao botao--perigo botao--pequeno" disabled={ocupado} onClick={() => void executar(aoExcluir)}>
              {ocupado ? "Excluindo…" : "Excluir foto"}
            </button>
            <button type="button" class="botao botao--contorno botao--pequeno" disabled={ocupado} onClick={() => definirExcluindo(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {foto.textoAlternativo.trim() === "" && avisoDoTexto === undefined && (
        <p class="campo__erro">Falta descrever esta foto. Sem isso a casa não pode ser ativada.</p>
      )}
      <div aria-live="polite">{falha !== undefined && <p class="campo__erro">{falha}</p>}</div>
    </li>
  );
}
