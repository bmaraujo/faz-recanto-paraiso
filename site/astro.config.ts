import preact from "@astrojs/preact";
import { defineConfig } from "astro/config";

import { reescreverRota } from "./src/lib/rotas";

// O Astro traz o próprio Vite; o tipo do plugin tem de ser o dele, não o do Vite da raiz.
type PluginDoAstro = NonNullable<NonNullable<Parameters<typeof defineConfig>[0]["vite"]>["plugins"]>[number];

/**
 * No servidor de desenvolvimento, reescreve `/casas/<slug>` para o shell do detalhe,
 * como a CloudFront Function fará em produção (mesma função, `lib/rotas.ts`).
 */
function reescritaDoDetalhe(): PluginDoAstro {
  return {
    name: "reescrita-do-detalhe-da-casa",
    configureServer(servidor) {
      servidor.middlewares.use((requisicao, _resposta, proximo) => {
        const [caminho = "", consulta] = (requisicao.url ?? "").split("?");
        const reescrito = reescreverRota(caminho);
        if (reescrito !== caminho) requisicao.url = consulta === undefined ? reescrito : `${reescrito}?${consulta}`;
        proximo();
      });
    },
  };
}

// Para ver dados reais em desenvolvimento:
//   PUBLIC_API_PROXY=https://<cloudfront-ou-function-url-da-api-publica>   (vitrine, `/api/*`)
//   PUBLIC_ADMIN_API_PROXY=https://<function-url-da-api-admin>             (backoffice, `/api/admin/*`)
// São duas funções diferentes: mandar tudo para a do admin faria a vitrine receber 401.
const alvoDaApi = process.env.PUBLIC_API_PROXY;
const alvoDaApiAdmin = process.env.PUBLIC_ADMIN_API_PROXY;
// As fotos vêm de `/midia/*` (CloudFront). Sem isto, as miniaturas do backoffice local não carregam.
const alvoDaMidia = process.env.PUBLIC_MIDIA_PROXY;

export default defineConfig({
  integrations: [preact()],
  // O site é 100% estático: `astro build` gera HTML/JS/CSS para o S3, sem servidor.
  output: "static",
  // O padrão do Astro 7 ("jsx") apaga espaços entre elementos inline em linhas separadas
  // ("Ver as casasComo funciona"). `true` mantém o comportamento que as páginas esperam.
  compressHTML: true,
  vite: {
    plugins: [reescritaDoDetalhe()],
    server: {
      proxy: {
        // `/api/admin` vem ANTES de `/api`: o Vite usa a primeira regra que casa.
        ...(alvoDaApiAdmin === undefined ? {} : { "/api/admin": { target: alvoDaApiAdmin, changeOrigin: true } }),
        ...(alvoDaApi === undefined ? {} : { "/api": { target: alvoDaApi, changeOrigin: true } }),
        ...(alvoDaMidia === undefined ? {} : { "/midia": { target: alvoDaMidia, changeOrigin: true } }),
      },
    },
  },
});
