/**
 * Marca de "não indexar" para a página de detalhe.
 *
 * O detalhe é um shell servido com HTTP 200 para QUALQUER `/casas/<slug-válido>`
 * (ADR-012). Quando a API diz que a casa não existe, a página mostra "não
 * encontramos", mas sem isto o Google poderia indexar esse soft-404 sob um título
 * genérico. O Google executa JS e respeita o `<meta name="robots">` inserido aqui.
 */
const SELETOR_ROBOTS = 'meta[name="robots"]';
const VALOR_NOINDEX = "noindex";

export function definirNoindex(documento: Document, ativo: boolean): void {
  const existente = documento.querySelector(SELETOR_ROBOTS);

  if (!ativo) {
    existente?.remove();
    return;
  }
  if (existente !== null) {
    existente.setAttribute("content", VALOR_NOINDEX);
    return;
  }

  const meta = documento.createElement("meta");
  meta.name = "robots";
  meta.content = VALOR_NOINDEX;
  documento.head.append(meta);
}
