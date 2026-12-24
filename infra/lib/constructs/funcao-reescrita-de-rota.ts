/**
 * Código da CloudFront Function (viewer-request) que roda só no comportamento do site.
 *
 * Faz três reescritas, porque o S3 (origem REST via OAC) não resolve "pastas":
 *  1. `/casas/<slug>` → o shell `/detalhe-da-casa/index.html` (a mesma regra de
 *     `site/src/lib/rotas.ts`; o slug vem do navegador, ADR-012);
 *  2. `/admin` e `/admin/*` sem extensão → o shell do backoffice `/admin/index.html` (SPA: o
 *     roteador do navegador escolhe a tela; `/admin/config.json` é arquivo e passa intacto);
 *  3. caminho terminado em `/` → `<caminho>index.html`; sem extensão → `<caminho>/index.html`.
 *
 * O texto da função é uma string porque a CloudFront Function roda em um runtime
 * próprio (sem imports). O teste executa este mesmo código e o compara com
 * as regras do site (`ehSlugValido`).
 */

/**
 * Cópia das regras de `@recanto/shared/slug` (RN5). Não dá para importar: o `cdk` roda o
 * JavaScript compilado em `node` puro e o pacote `shared` exporta TypeScript. O teste
 * `funcao-de-rota.test.ts` compara com `ehSlugValido`, então uma divergência falha o build.
 */
const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SLUG_TAMANHO_MINIMO = 3;
const SLUG_TAMANHO_MAXIMO = 60;

export const CAMINHO_SHELL_DETALHE = "/detalhe-da-casa/index.html";
export const CAMINHO_SHELL_ADMIN = "/admin/index.html";

export const CODIGO_FUNCAO_REESCRITA = `
var SLUG = ${SLUG_REGEX.toString()};
var SHELL = '${CAMINHO_SHELL_DETALHE}';
var SHELL_ADMIN = '${CAMINHO_SHELL_ADMIN}';

function handler(event) {
  var request = event.request;
  var uri = request.uri;

  if (uri.indexOf('/casas/') === 0) {
    var slug = uri.slice(7).replace(/\\/$/, '');
    if (slug.length >= ${String(SLUG_TAMANHO_MINIMO)} && slug.length <= ${String(SLUG_TAMANHO_MAXIMO)} && SLUG.test(slug)) {
      request.uri = SHELL;
      return request;
    }
  }

  if (uri === '/admin' || uri.indexOf('/admin/') === 0) {
    if (uri.slice(uri.lastIndexOf('/') + 1).indexOf('.') === -1) {
      request.uri = SHELL_ADMIN;
      return request;
    }
  }

  if (uri.slice(-1) === '/') {
    request.uri = uri + 'index.html';
  } else if (uri.lastIndexOf('.') < uri.lastIndexOf('/')) {
    request.uri = uri + '/index.html';
  }
  return request;
}
`;
