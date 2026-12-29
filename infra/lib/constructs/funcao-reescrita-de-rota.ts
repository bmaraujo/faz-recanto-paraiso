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

const DOMINIO_REGEX = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** `www.<dominio>` → `<dominio>` (301). Uma origem só: o login e o CORS valem para ela. */
function trechoDoRedirecionamento(dominio: string): string {
  // O valor entra no texto de um programa: recusa qualquer coisa que não seja um domínio.
  if (!DOMINIO_REGEX.test(dominio)) throw new Error(`Domínio inválido: ${dominio}`);
  return `
  var host = request.headers.host && request.headers.host.value;
  if (host === 'www.${dominio}') {
    var pares = [];
    Object.keys(request.querystring).forEach(function (chave) {
      var item = request.querystring[chave];
      (item.multiValue || [item]).forEach(function (v) {
        pares.push(v.value === '' ? chave : chave + '=' + v.value);
      });
    });
    var destino = 'https://${dominio}' + uri + (pares.length ? '?' + pares.join('&') : '');
    return { statusCode: 301, statusDescription: 'Moved Permanently', headers: { location: { value: destino } } };
  }
`;
}

/** `dominioComWww` só quando o domínio próprio já está ligado à distribuição. */
export function codigoDaFuncaoDeRota(dominioComWww?: string): string {
  return `
var SLUG = ${SLUG_REGEX.toString()};
var SHELL = '${CAMINHO_SHELL_DETALHE}';
var SHELL_ADMIN = '${CAMINHO_SHELL_ADMIN}';

function handler(event) {
  var request = event.request;
  var uri = request.uri;
${dominioComWww ? trechoDoRedirecionamento(dominioComWww) : ""}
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
}

export const CODIGO_FUNCAO_REESCRITA = codigoDaFuncaoDeRota();
