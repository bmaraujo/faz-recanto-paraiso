# ADR-012 — O site consome a API viva no navegador

| | |
|---|---|
| **Status** | Aceito |
| **Data** | 2026-12-22 |
| **Origem** | **Diverge do [ADR-009](./ADR-009-conteudo-no-banco-com-publicacao.md)** (substitui a parte "publicação estática") e muda a premissa de "HTML por casa" do [ADR-001](./ADR-001-hospedagem-estatica.md) |

## Contexto

O [ADR-009](./ADR-009-conteudo-no-banco-com-publicacao.md) escolheu "banco + rebuild por
pipeline": o admin clica em *Publicar*, uma Lambda grava `_dados/*.json` no S3, o
GitHub Actions roda `astro build` e o site é regerado com **uma página HTML por casa**.

Ao implementar a Fase 1 as peças ficaram assim:

- A `api-publica` já existe, sanitiza o HTML (`descricaoHtml`, `regrasHtml`,
  `comoChegarHtml`) e responde `GET /api/casas`, `GET /api/casas/{slug}` e
  `GET /api/config-publica` com `Cache-Control: public, max-age=300`.
- O `publicar-conteudo`, o workflow e os JSONs **não existem**. Construí-los é a parte
  mais cara e mais frágil do ADR-009 (callback autenticado, estado de publicação,
  publicação travada, `s3 sync --delete` perigoso, injeção no pipeline).
- A decisão de rumo de 2026-10-14, anotada no UC-P01, já descrevia o site lendo a API.

A pergunta foi feita ao proprietário do projeto com as consequências expostas
(SEO por casa mais fraco; vitrine vazia se a API cair). A resposta foi:
**"Tudo no navegador, API viva".**

## Alternativas

| Opção | SEO por casa | Funciona com a API fora | Peças a construir | Latência da edição |
|---|---|---|---|---|
| **API viva no navegador** | Fraco (shell genérico) | **Não** | Nenhuma além da API | ~5 min (cache) |
| Rebuild por pipeline (ADR-009) | Excelente | Sim | Lambda, workflow, JSONs, estado | 1–3 min |
| Build lê a API e gera as páginas | Excelente | Sim (após o build) | Workflow + gatilho de rebuild | Até o próximo build |
| SSR em Lambda | Excelente | Não | Adaptador, Lambda por página | Imediata |

## Decisão

**O site é 100% estático e genérico; todo conteúdo de casa vem da API pública, no
navegador, em ilhas Preact.** Não há `_dados/*.json`, nem `getStaticPaths()` por casa,
nem rebuild quando o admin edita.

```
Admin edita  →  DynamoDB  →  GET /api/*  →  navegador (ilha Preact)
```

### Rota do detalhe

Como não existe uma página por casa, há **um shell** `/detalhe-da-casa/`. A URL pública
continua `/casas/<slug>`; o servidor a reescreve para o shell e a ilha lê o slug do
`window.location`.

- Regra única e pura em `site/src/lib/rotas.ts` (`reescreverRota`), testada.
- Desenvolvimento: plugin do Vite usa essa função.
- Produção: uma **CloudFront Function** deve usar a mesma regra. **Ainda não existe**,
  porque o CloudFront ainda não foi criado.
- O shell não vive sob `/casas/` para um slug `detalhe` nunca colidir com ele.
- Slug fora do formato (`ehSlugValido`) não é reescrito: cai no 404 do site sem chamar a API.

### Mock

`PUBLIC_API_MOCK=1` serve dados de exemplo para trabalhar sem AWS. Um teste roda o build
de produção e falha se o marcador do mock aparecer no `dist/`.

## Consequências

### Positivas
- **Corta a peça mais cara da Fase 1**: o pipeline de publicação (Lambda, workflow,
  estado, callback, `s3 sync --delete`).
- Edição aparece em até ~5 minutos (cache da API), sem passo manual de publicar.
- Uma única fonte de verdade: acabam as "duas cópias" do conteúdo.
- O JavaScript do site é pequeno (~37 KB sem compressão neste primeiro corte).

### Negativas (assumidas)
- **Sem HTML por casa, o SEO por casa é mais fraco.** `<title>` e meta description são
  ajustados no cliente. O scraper de Open Graph (WhatsApp, Facebook) **não executa JS**:
  um link `/casas/<slug>` compartilhado mostrará o título e a imagem **genéricos** do
  shell. O Google indexa JS, mas com atraso e de forma inconsistente (premissa do
  ADR-009, **não medida aqui**).
- **Com a API fora do ar a vitrine fica vazia** (com erro e "tentar novamente"). Perde-se
  a resiliência que o ADR-009 listava como vantagem.
- LCP depende de duas viagens (HTML+JS, depois a API), pior que HTML pronto no 3G. A meta
  de Lighthouse ≥ 90 **precisa ser medida**, não presumida.
- O 404 de slug inexistente é desenhado na tela (ilha), não é um status HTTP 404.
  Para o Google, `/casas/qualquer-coisa` responde 200. **Mitigação adotada:** a ilha
  insere `<meta name="robots" content="noindex">` quando a API responde "não
  encontrado" (`lib/seo.ts`) e o remove quando a casa carrega. Depende de o Google
  executar o JS; não foi verificado em produção.
- **Astro 6 em vez de 7** (Node da máquina). `npm audit` acusa `astro` e `sharp`, mas
  os advisories são de recursos que o site não usa (conferido por leitura dos títulos
  e `grep`, sem auditoria exaustiva). Saída rastreada na
  [issue #26](https://github.com/bmaraujo/faz-recanto-paraiso/issues/26).
- `sitemap.xml` não pode ser gerado no build a partir de `casas.json`.

### O que fica mais difícil
- Compartilhar uma casa com prévia correta no WhatsApp.
- `sitemap.xml` com as casas ativas e JSON-LD `VacationRental` por casa.

## Questões em aberto

1. **Prévia/SEO por casa.** Se virar problema de negócio, a saída barata é gerar só o
   `<head>` por casa (CloudFront Function ou Lambda pequena que lê a API), sem voltar ao
   pipeline completo. Custo e desenho não avaliados.
2. **`sitemap.xml`** e o que sobra do [UC-A14](../02-casos-de-uso/admin/UC-A14-publicar-site.md):
   sem JSONs nem rebuild, "Publicar site" perde o propósito original. Resta decidir se
   o UC é removido, se vira "regerar sitemap" ou se fica para uma fase posterior.
3. **Critério de aceite "com a `api-publica` desligada o conteúdo continua visível"**
   (Fase 1) deixa de valer e foi trocado por "mostra erro com tentar novamente".

## Quando revisar

| Gatilho | Reconsiderar |
|---|---|
| Prévia no WhatsApp/Facebook com título genérico incomodar | Gerar o `<head>` por casa (questão 1) |
| Lighthouse mobile < 90 em `/casas/<slug>` | Mover o fetch para o servidor (build ou borda) |
| Tráfego orgânico não aparecer no Google após alguns meses | Voltar ao rebuild por pipeline (ADR-009) |
| API cair com frequência | Cache de borda mais longo, ou JSON estático de contingência |
