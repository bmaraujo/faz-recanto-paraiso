/**
 * Galeria simples: foto grande e miniaturas. A foto principal (a primeira) é o
 * LCP da página de detalhe, por isso carrega já e com prioridade; as demais só
 * quando escolhidas. Lightbox e gesto de arrastar ficam para uma próxima entrega.
 */
import type { FotoPublica } from "@recanto/shared";
import { useState } from "preact/hooks";

export function Galeria({ fotos, nomeDaCasa }: { fotos: FotoPublica[]; nomeDaCasa: string }) {
  const [indice, definirIndice] = useState(0);
  const atual = fotos[indice];
  if (atual === undefined) return null;

  return (
    <section aria-label={`Fotos da ${nomeDaCasa}`}>
      <img
        class="galeria__principal"
        src={atual.url}
        alt={atual.textoAlternativo}
        width={atual.largura}
        height={atual.altura}
        loading="eager"
        fetchpriority="high"
        decoding="async"
      />
      {atual.legenda !== "" && <p class="galeria__legenda">{atual.legenda}</p>}

      {fotos.length > 1 && (
        <ul class="galeria__miniaturas">
          {fotos.map((foto, posicao) => (
            <li key={foto.url}>
              <button
                type="button"
                class="galeria__miniatura"
                aria-current={posicao === indice}
                aria-label={`Ver foto ${posicao + 1} de ${fotos.length}: ${foto.textoAlternativo}`}
                onClick={() => definirIndice(posicao)}
              >
                <img src={foto.url} alt="" width={foto.largura} height={foto.altura} loading="lazy" decoding="async" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
