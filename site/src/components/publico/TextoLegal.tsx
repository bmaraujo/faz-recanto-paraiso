/**
 * Privacidade, termos e cancelamento (UC-A13). O HTML já vem convertido e sanitizado do servidor
 * (`lib/markdown.ts`); o Markdown cru nunca é injetado.
 */
import type { ConfigPublicaResposta } from "@recanto/shared";

import { obterConfigPublica } from "../../lib/api";
import { useRecurso } from "../../lib/useRecurso";

export type PaginaLegal = "privacidade" | "termos" | "cancelamento";

const CAMPO_DA_PAGINA = {
  privacidade: "privacidadeHtml",
  termos: "termosHtml",
  cancelamento: "cancelamentoHtml",
} as const satisfies Record<PaginaLegal, keyof ConfigPublicaResposta>;

export function TextoLegal({ pagina }: { pagina: PaginaLegal }) {
  const { estado, tentarNovamente } = useRecurso(obterConfigPublica, []);

  if (estado.situacao === "carregando") {
    return (
      <p role="status" aria-live="polite">
        Carregando…
      </p>
    );
  }
  if (estado.situacao === "erro") {
    return (
      <div class="mensagem mensagem--erro" role="alert">
        <p>Não conseguimos carregar este texto.</p>
        <button type="button" class="botao" onClick={tentarNovamente}>
          Tentar novamente
        </button>
      </div>
    );
  }
  const html = estado.dados[CAMPO_DA_PAGINA[pagina]];
  if (html === undefined) {
    return <p class="mensagem">Este texto ainda não foi publicado. Fale com o proprietário pelo WhatsApp.</p>;
  }
  return <div class="html-da-casa" dangerouslySetInnerHTML={{ __html: html }} />;
}
