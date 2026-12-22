import type { CasaPublicaResumo } from "@recanto/shared";

import { formatarAPartirDe, formatarCapacidade } from "../../lib/formato";
import { caminhoDaCasa } from "../../lib/rotas";
import { contar, rotuloComodidade } from "../../lib/rotulos";

interface Props {
  casa: CasaPublicaResumo;
  /** A primeira imagem da página é o LCP: carrega já e com prioridade; as outras, só ao rolar. */
  prioridade?: boolean;
}

export function CardCasa({ casa, prioridade = false }: Props) {
  const { fotoPrincipal } = casa;

  return (
    <article class="card">
      <a class="card__link" href={caminhoDaCasa(casa.slug)}>
        <img
          class="card__imagem"
          src={fotoPrincipal.url}
          alt={fotoPrincipal.textoAlternativo}
          width={fotoPrincipal.largura}
          height={fotoPrincipal.altura}
          loading={prioridade ? "eager" : "lazy"}
          fetchpriority={prioridade ? "high" : "auto"}
          decoding="async"
        />
        <div class="card__corpo">
          <h3 class="card__titulo">{casa.nome}</h3>
          <p class="card__fatos">
            {formatarCapacidade(casa.capacidadeMaxima)} · {contar(casa.quartos, "quarto", "quartos")} ·{" "}
            {contar(casa.banheiros, "banheiro", "banheiros")}
          </p>
          <p>{casa.resumo}</p>
          {casa.comodidadesDestaque.length > 0 && (
            <p class="card__fatos">{casa.comodidadesDestaque.map(rotuloComodidade).join(" · ")}</p>
          )}
          <p class="card__preco">{formatarAPartirDe(casa.diariaMinimaCentavos)} por noite</p>
        </div>
      </a>
    </article>
  );
}
