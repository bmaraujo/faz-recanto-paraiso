/**
 * Markdown → HTML seguro, para o texto que o admin escreve e o visitante lê
 * (`descricao`, `regras`, `comoChegar` — UC-P01; depois, os e-mails — ADR-007).
 *
 * Duas camadas, de propósito (ADR-007: "a sanitização é a segunda camada"):
 *
 * 1. `markdown-it` com `html: false`: HTML cru digitado no Markdown vira **texto
 *    escapado**, nunca tag. Sozinha, já impede `<script>` e `onerror=`.
 * 2. `sanitize-html` com allowlist de tags, atributos e esquemas de URL: protege
 *    contra o que a camada 1 não previne — uma vulnerabilidade futura no
 *    renderizador, ou um link `javascript:` que ele deixe passar.
 *
 * O resultado é seguro para entrar no HTML por `set:html`/`innerHTML`; o navegador
 * nunca recebe Markdown cru nem injeta HTML que não passou por aqui
 * (docs/03-tecnico/03-api-publica.md).
 */

import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";

const renderizador = new MarkdownIt({
  html: false, // HTML cru no texto do admin vira texto, não tag
  linkify: false, // URL solta no texto não vira link sozinha
  typographer: false, // não troca aspas/hífens: o texto sai como foi escrito
});

/** `h1` fica de fora: a página já tem o seu (o nome da casa). */
const TAGS_PERMITIDAS = [
  "p",
  "br",
  "strong",
  "em",
  "ul",
  "ol",
  "li",
  "h2",
  "h3",
  "h4",
  "blockquote",
  "hr",
  "a",
] as const;

/** Só `http(s)`, e-mail e telefone — nunca `javascript:`, `data:` ou `vbscript:`. */
const ESQUEMAS_PERMITIDOS = ["http", "https", "mailto", "tel"];

const OPCOES_SANITIZACAO: sanitizeHtml.IOptions = {
  allowedTags: [...TAGS_PERMITIDAS],
  allowedAttributes: { a: ["href", "rel", "target"] },
  allowedSchemes: ESQUEMAS_PERMITIDOS,
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false, // `//evil.com` herdaria o esquema da página
  // Tag fora da allowlist some, mas o texto de dentro fica (padrão "discard").
  transformTags: {
    // `noopener noreferrer` em todo link externo (UC-P01, "Segurança e privacidade").
    a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer", target: "_blank" }),
  },
};

/**
 * A camada 2 sozinha. Exportada para ser testada **independentemente da camada 1**:
 * com `html: false` o `markdown-it` já neutraliza quase tudo, então um teste só do
 * fluxo completo nunca provaria que o sanitizador funciona — e ele existe justamente
 * para o dia em que a camada 1 falhar.
 */
export function sanitizarHtml(html: string): string {
  return sanitizeHtml(html, OPCOES_SANITIZACAO).trim();
}

export function renderizarMarkdownSeguro(markdown: string): string {
  return sanitizarHtml(renderizador.render(markdown));
}
