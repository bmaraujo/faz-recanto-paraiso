/** Uma foto que está chegando: preparo, envio com progresso, descrição obrigatória, e falha só dela. */
import { useState } from "preact/hooks";

import type { ItemDeUpload } from "../../lib/admin/gerenciadorDeUploads";

import { TEXTO_ALTERNATIVO_AJUDA, TEXTO_ALTERNATIVO_EXEMPLO, TEXTO_ALTERNATIVO_ROTULO } from "./textosDeFoto";

export function CartaoDeUpload({
  item,
  aoConcluir,
  aoTentarNovamente,
  aoRemover,
}: {
  item: ItemDeUpload;
  aoConcluir: (textoAlternativo: string, legenda: string) => void;
  aoTentarNovamente: () => void;
  aoRemover: () => void;
}) {
  const [texto, definirTexto] = useState("");
  const [legenda, definirLegenda] = useState("");
  const idTexto = `${item.id}-texto`;

  return (
    <li class={item.estado === "falhou" ? "foto-cartao foto-cartao--falhou" : "foto-cartao foto-cartao--chegando"}>
      <div class="foto-cartao__imagem">
        {item.miniatura === undefined ? (
          <span class="admin-casa__sem-foto">{item.estado === "falhou" ? "Sem imagem" : "Preparando…"}</span>
        ) : (
          <img src={item.miniatura} alt="" />
        )}
      </div>
      <p class="foto-cartao__nome">{item.nome}</p>

      {(item.estado === "na-fila" || item.estado === "preparando") && (
        <p role="status">{item.estado === "na-fila" ? "Na fila…" : "Preparando imagem…"}</p>
      )}

      {item.estado === "enviando" && (
        <div role="status">
          <p>Enviando… {item.progresso}%</p>
          <progress max={100} value={item.progresso} aria-label={`Envio de ${item.nome}`} />
        </div>
      )}

      {(item.estado === "aguardando-descricao" || item.estado === "registrando") && (
        <form
          class="foto-cartao__descricao"
          onSubmit={(evento) => {
            evento.preventDefault();
            aoConcluir(texto, legenda);
          }}
        >
          <p class="campo__ajuda">Foto enviada. Descreva-a para concluir.</p>
          <div class="campo">
            <label class="campo__rotulo" for={idTexto}>
              {TEXTO_ALTERNATIVO_ROTULO} *
            </label>
            <input id={idTexto} class="campo__controle" type="text" value={texto} aria-required="true" aria-describedby={`${idTexto}-ajuda`} disabled={item.estado === "registrando"} onInput={(e) => definirTexto(e.currentTarget.value)} />
            <p class="campo__ajuda" id={`${idTexto}-ajuda`}>
              {TEXTO_ALTERNATIVO_AJUDA} {TEXTO_ALTERNATIVO_EXEMPLO}
            </p>
          </div>
          <div class="campo">
            <label class="campo__rotulo" for={`${idTexto}-legenda`}>
              Legenda (opcional)
            </label>
            <input id={`${idTexto}-legenda`} class="campo__controle" type="text" value={legenda} disabled={item.estado === "registrando"} onInput={(e) => definirLegenda(e.currentTarget.value)} />
          </div>
          <div class="confirmar-exclusao__botoes">
            <button type="submit" class="botao botao--pequeno" disabled={item.estado === "registrando"}>
              {item.estado === "registrando" ? "Salvando…" : "Concluir"}
            </button>
            <button type="button" class="botao botao--contorno botao--pequeno" disabled={item.estado === "registrando"} onClick={aoRemover}>
              Descartar
            </button>
          </div>
        </form>
      )}

      {item.estado === "falhou" && (
        <div class="confirmar-exclusao__botoes">
          {!item.definitivo && (
            <button type="button" class="botao botao--pequeno" onClick={aoTentarNovamente}>
              Tentar novamente
            </button>
          )}
          <button type="button" class="botao botao--contorno botao--pequeno" onClick={aoRemover}>
            Remover
          </button>
        </div>
      )}

      <div aria-live="polite">{item.mensagem !== undefined && <p class={item.estado === "falhou" ? "campo__erro" : "campo__ajuda"}>{item.mensagem}</p>}</div>
    </li>
  );
}
