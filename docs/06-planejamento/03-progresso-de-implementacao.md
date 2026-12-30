# 03 — Progresso de implementação

Registro do que já foi **construído em código** — diferente de
[01 — fases e critérios de aceite](./01-fases-e-criterios-de-aceite.md) (o que *deveria*
existir em cada fase) e de [02 — pendências do proprietário](./02-pendencias-definir.md)
(o que falta *decidir*, não construir).

Atualize este arquivo a cada entrega (um commit = uma entrega, por convenção deste
projeto). Sem isso, a única forma de saber "o que já existe" é reler código ou `git log`.

---

## Como ler esta tabela

- **Fase**: a fase do [plano](./01-fases-e-criterios-de-aceite.md) a que a entrega pertence.
- **UC**: caso de uso relacionado, quando houver.
- **Commit**: hash curto em `main`. Todos os commits até aqui foram mergeados por PR
  (o fluxo deste projeto é: implementar numa branch `feat/...`, revisar, mergear pela
  UI do GitHub — nunca `git push` direto para `main`).

| # | Data | Fase | UC | Entrega | Commit |
|---|---|---|---|---|---|
| 1 | 2026-10-12 | 0 | — | Monorepo (npm workspaces, TS `strict`, Vitest) + `dominio/datas.ts` | `62587e8` |
| 2 | 2026-10-12 | 0 | — | Região `sa-east-1` para dados; `PRICE_CLASS_ALL` no CloudFront (só o ACM em `us-east-1`) — [ADR-011](../adr/ADR-011-regiao-sa-east-1.md) | `9e29143` |
| 3 | 2026-10-12 | 1 | UC-P03 | `dominio/precos.ts` — `calcularCotacao`, `validarConfigPrecos` | `7a40776` |
| 4 | 2026-10-12 | 1 | UC-P03 | Correção de acentuação em `nomeDoDiaDaSemana` ("Sábado", "Terça-feira") | `5cffd56` |
| 5 | 2026-10-12 | 1 | UC-P02 | `dominio/disponibilidade.ts` — noites ocupadas, conflito, agrupamento contíguo | `42d4a8d` |
| 6 | 2026-10-12 | 1 | UC-P02/P03 | Schemas zod de preço, cotação e disponibilidade (`packages/shared/src/schemas/`) | `0ec878f` |
| 7 | 2026-10-12 | 1 | UC-A02 | Parte pura de Casa: slug, URL de mapa, gate de ativação (`dominio/casas.ts`) | `be89a36` |
| 8 | 2026-10-12 | 1 | UC-P03 | `dominio/formato.ts` — formatação de moeda | `b1cb6b4` |
| 9 | 2026-10-12 | 0 | — | Scaffold do workspace `backend/` + `GET /api/saude` | `4a90499` |
| 10 | 2026-10-12 | 1 | UC-P02 | `GET /api/casas/{id}/disponibilidade` + `lib/db.ts` + `domain/` + regra de ESLint de camadas + DynamoDB Local (Docker Compose) | `9e567be` |
| 11 | 2026-10-12 | 1 | UC-P03 | `POST /api/cotacao` — recalcula preço e disponibilidade no servidor | `3a0352a` |
| 12 | 2026-10-14 | 0 | — | Registro de progresso (este arquivo) | `2b502c6` |
| 13 | 2026-10-14 | 1 | UC-A13 | `GET /api/config-publica` — projeção pública de `CONFIG/GERAL` (RN14) + `obterConfigGeral` único em `lib/db.ts` (substitui `obterConfigGeralCotacao`) | `fe41158` |
| 14 | 2026-10-14 | 0 | UC-A01 | `infra/` nasce: stacks `dados` (DynamoDB + SSM) e `auth` (Cognito User Pool, App Client, domínio, grupo `admin`), com testes de infraestrutura (`aws-cdk-lib/assertions`) | `7374dcc` |
| 15 | 2026-10-14 | 1 | UC-A01 | `backend/src/lib/auth.ts` (`exigirAdmin`) + `lib/erros.ts` (`ErroHttp`) — verifica o JWT do Cognito, testado com JWKS de teste local via `cacheJwks` | `70bc948` |
| 16 | 2026-10-17 | 1 | UC-A02 | Tipo `Casa` completo (`Foto`, `Cama`, `Localizacao`, `Distancia`, `StatusCasa`) em `dominio/casas.ts`; `ESTADOS_CASA` extraído como fonte única do enum, compartilhado com `statusCasaSchema` | `a60bc95` |
| 17 | 2026-10-17 | 1 | UC-A02 | `POST /api/admin/casas` — `handlers/api-admin.ts` nasce; `lib/db.ts#criarCasa` (transação com unicidade de slug, RN3); `decodificarCorpo` movido para `lib/http.ts`, compartilhado com `api-publica.ts` | `b17ca47` |
| 18 | 2026-10-17 | 1 | UC-A02 | `PUT /api/admin/casas/{casaId}` (E9, RN4) — `lib/db.ts#obterCasa`/`atualizarCasa`; `ehEdicaoDeSlugPermitida` (RN4) em `dominio/casas.ts`; `casaArmazenadaSchema`/`fotoSchema` validam a forma na leitura | `70b1f6c` |
| 19 | 2026-10-17 | 1 | UC-A02 | `POST /api/admin/casas/{casaId}/status` — fecha o ciclo `RASCUNHO`→`ATIVA`↔`INATIVA`; `lib/db.ts#alterarStatusCasa` incrementa `versao` atomicamente; `avaliarCompletudeParaAtivar` (RN7) valida antes de `ATIVA` | `e9638e6` |
| 20 | 2026-10-17 | 1 | UC-A02 | `GET /api/admin/casas` (lista, via `GSI1`) e `GET /api/admin/casas/{casaId}` (detalhe) — `lib/db.ts#listarCasas`; `completa`/`temPrecos` calculados na resposta, `reservasAtivas` fixo em `0` até existir reserva de verdade | `0e1658a` |
| 21 | 2026-10-17 | 1 | UC-A02 | `DELETE /api/admin/casas/{casaId}` (RN14) — fecha o CRUD; `lib/db.ts#excluirCasa`/`existeOcupacaoFutura` (verificação real sobre `OCUPACAO#`, não um placeholder, mesmo sem reserva/bloqueio ainda escrevendo lá) | `576902f` |
| 22 | 2026-10-17 | 1 | UC-A03 | `infra/` ganha `stack-frontend` — só o bucket S3 (RN10/RN11 de UC-A03), sem CloudFront/ACM/domínio ainda; nome do bucket não fixado (unicidade global, diferente da tabela) | `efbe4f0` |
| 23 | 2026-10-19 | 1 | UC-A03 | `infra/` ganha `stack-backend` — Lambdas `api-publica`/`api-admin` (`lib/constructs/lambda-node.ts`, `lambda.Function` + asset do `esbuild` já existente, não `NodejsFunction`), Function URLs `NONE`, IAM de menor privilégio real (sem `dynamodb:Scan`; S3 restrito a `midia/casas/*`) | `bd483cf` |
| 24 | 2026-10-20 | 1 | UC-A03 | `POST /api/admin/casas/{casaId}/fotos/upload` — primeira rota de UC-A03; `lib/s3.ts` nasce (`criarPresignedPostFoto`); `construirChaveFoto`/`TIPOS_FOTO_ACEITOS`/`LIMITE_FOTOS_POR_CASA` em `dominio/casas.ts`; `fotoUploadSchema` em `schemas/casa.ts`; `stack-backend` ganha o env `BUCKET` na `api-admin` | `44bc66d` |
| 25 | 2026-10-20 | 1 | UC-A03 | Correção: `contentType` fora da allowlist (RN2, ex. SVG) agora responde `422 TIPO_NAO_SUPORTADO`, como o contrato técnico pede — a entrega 24 respondia `400 ENTRADA_INVALIDA`, porque a checagem estava dentro do `z.enum()` do zod em vez de ser regra de negócio no handler | `e0f3751` |
| 26 | 2026-10-20 | 1 | UC-A03 | `POST /api/admin/casas/{casaId}/fotos` — registro com verificação real (RN13 magic number, RN14 dimensões via `image-size`); `domain/fotos.ts` nasce (pura, zero mock); `lib/s3.ts` ganha `obterMetadadosObjeto`/`lerInicioObjeto`/`apagarObjeto`; `lib/db.ts#registrarFoto` fecha a corrida do limite de 40 fotos com `size(fotos) < :limite` na própria condição da escrita (RN1); `registrarFotoSchema` em `schemas/casa.ts` | `7468f87` |
| 27 | 2026-12-18 | 0 | — | **Primeiro `cdk deploy` de `dev` (conta `627010764306`, `sa-east-1`)** + dois bugs que só existiam no ambiente real: o bundle ESM das Lambdas quebrava ao iniciar (502 em tudo — dependências CommonJS do AWS SDK pedem `require`; banner `createRequire` em `esbuild.config.mjs`) e registrar foto de chave inexistente dava 502 (o S3 devolve 403, não 404, sem `s3:ListBucket`; `lib/s3.ts` trata 403 como objeto inexistente). `concorrenciaReservada` vira opcional por stage (conta nova tem limite de 10 execuções e a AWS proíbe reservar). `deploy`/`synth`/`diff` passam a fazer o build do backend antes | `95d1f75`, `de40405` |
| 28 | 2026-12-18 | 1 | UC-A04 | `GET`/`PUT .../precos` e `POST .../precos/validar`; `lib/db.ts` ganha `obterPrecosArmazenados`/`salvarPrecos` (transação: preços + snapshot do histórico + `publicacaoPendente`)/`apagarHistoricoPrecos`; teto de sanidade de R$ 100.000,00 (`LIMITE_VALOR_CENTAVOS`); `precosEdicaoSchema`/`validarPrecosSchema`; contagens do schema de preços passam a aceitar 0 (para o `422` do UC, não um `400`). Também fecha a cobertura de `domain/fotos.ts`, que estava abaixo de 95% desde a entrega 26 | `77e5a87` |
| 29 | 2026-12-21 | 1 | UC-P01 | `GET /api/casas` e `GET /api/casas/{slug}` — a vitrine pública. `shared/dominio/vitrine.ts` (projeção por allowlist, `calcularDiariaMinima`, `ordenarCasasParaVitrine`, tipos de resposta reaproveitáveis pelo site); `lib/markdown.ts` (`markdown-it` + `sanitize-html`); `lib/db.ts` ganha `listarCasasAtivas`/`obterCasaPorSlug`/`obterConfigPrecosDeCasas` (`BatchGetItem`, sem N+1); `ehSlugValido` + constantes de tamanho do slug; `stack-backend` ganha `dynamodb:BatchGetItem` na `api-publica` | `8702913`, `f1ab907`, `cd4f4f0` |
| 30 | 2026-12-21 | 1 | UC-A03 | Gestão da galeria: `PUT .../fotos/ordem`, `PUT .../fotos/{fotoId}` (texto alternativo, legenda, principal) e `DELETE .../fotos/{fotoId}`. `domain/galeria.ts` nasce (`reordenarFotos`, `editarFoto`, `excluirFoto` — puras); `lib/db.ts#substituirFotos` (versão otimista); `ordemFotosSchema`/`editarFotoSchema`. Excluir uma casa passa a apagar as fotos dela do S3 (fecha a pendência das fotos órfãs). UC-A03 fica completo no backend. Revisão do PR #22: gravações da galeria passam por `alterarGaleria` (releitura e até 3 tentativas em conflito de versão) e o texto alternativo é aparado (`trim`) | `1405395`, `29ed100` |
| 31 | 2026-12-22 | 0 | — | **Segundo deploy de `dev`** (só a stack de backend mudou: `dynamodb:BatchGetItem` na `api-publica` e o código novo das duas Lambdas) e **validação de ponta a ponta no ambiente real**: casa de teste criada, com preços, 3 fotos enviadas ao S3, galeria reordenada/editada/excluída, ativação, vitrine pública e exclusão da casa — 35 verificações, todas ok. Só documentação | `ec40b33` |
| 32 | 2026-12-22 | 1 | UC-A05 | Bloqueio de datas: `POST`/`GET /api/admin/bloqueios` e `DELETE /api/admin/bloqueios/{bloqueioId}`. `domain/bloqueios.ts` (noites inclusivas, o que impede o bloqueio, quais noites a remoção pode apagar — puro); `lib/bloqueios.ts` (transação bloqueio + noites, condição que nunca sobrescreve reserva, remoção só do que é do bloqueio, listagem por GSI1); `handlers/admin-bloqueios.ts`; `criarBloqueioSchema`/`consultaBloqueiosSchema`. `lerCorpoJson` passa para `lib/http.ts` e `ehUlid` para o `shared`. Casa com bloqueio futuro passa a recusar exclusão de verdade (RN14 do UC-A02) | `d1d9193` |
| 33 | 2026-12-22 | 1 | UC-P01, UC-P07 (parcial) | **Primeiro corte do `site/`** (Astro 6 + Preact, workspace npm): home, `/casas` com filtro por capacidade, detalhe `/casas/<slug>` (galeria simples, comodidades, camas, regras, localização, valores), `/404` e botão de WhatsApp (link `wa.me`). Tudo lido da **API viva no navegador** ([ADR-012](../adr/ADR-012-site-consome-api-viva.md)), com modo mock offline. Faltam calendário, simulador, páginas de texto, lightbox e SEO por casa. `@recanto/shared` ganhou subcaminhos `/slug`, `/formato` e `/datas` | `a9250ee`, `5d38d0c`, `8eabe41` |
| 34 | 2026-12-23 | 1 | UC-P02, UC-P03 | **Calendário de disponibilidade e simulador de preço no site**: calendário de um mês com navegação (carrega a disponibilidade em pedaços de 3 meses e acumula), hóspedes e cotação (valor local instantâneo com a mesma `calcularCotacao` do servidor, confirmado por `POST /api/cotacao` com debounce), pré-seleção por `?checkin=&checkout=` e datas na mensagem do WhatsApp. `PeriodoEspecialPublico` ganhou o campo `tipo` (contrato público, aditivo). Teste de interação com `happy-dom` | _pendente_ |
| 35 | 2026-12-23 | 1 | UC-P01 (home) | **Home redesenhada em volta da foto da entrada da fazenda**: hero em duas colunas (foto vertical inteira no desktop; recorte largo no celular), WebP responsivo gerado por script versionado (`npm run imagens -w site`, sem metadados), seção "Como funciona", faixa de chamada, cabeçalho, rodapé e cards refinados. Revisão do PR #29: card da home sem prioridade de imagem (o hero é o LCP), anel de foco claro nas seções escuras, rodapé que só cita o WhatsApp quando ele existe, `rem` nos `media`, ordem de leitura e sem ano congelado | _pendente_ |
| 36 | 2026-12-23 | 1 | Infra (CloudFront) | **Stack `cdn`** (distribuição CloudFront em `*.cloudfront.net`): site e `/midia/*` do S3 via OAC, `/api/*` e `/api/admin/*` nas Function URLs (sem OAC), CloudFront Function de reescrita (`/casas/<slug>` e pastas), cabeçalhos de segurança, sem log e sem WAF. Script `npm run publicar -w site`. **Implantado em `dev`** (3 stacks: `Frontend`, `Backend`, `Cdn`) e site publicado; conferido por `curl`: páginas, reescrita `/casas/<slug>`, 404 próprio, cabeçalhos, `/api/*` (inclusive POST) e `/api/admin/*` (401 sem token). Visual ainda não visto em navegador | _pendente_ |
| 37 | 2026-12-23 | 1 | Infra (CI/CD) | **Deploy por release**: stack `cicd` (role OIDC por stage, `sub` exato do Environment, sem `AdministratorAccess`), workflow `deploy.yml` (verificar → dev automático → prod com aprovação) e `ci.yml` (PRs, sem credenciais). Testes de segurança da role com mutações (curinga no `sub`, política administradora, sessão de 12 h, `Deny` da mídia: todas barradas). **Escrito e testado localmente; role AINDA NÃO implantada e workflows nunca rodaram no GitHub** | _pendente_ |
| 38 | 2026-12-24 | 1 | UC-A01, UC-A02 (lista) | **Backoffice, fatia 1 (acesso)**: SPA em `/admin` (Preact, roteador mínimo) com login Authorization Code + PKCE (`lib/admin/sessao.ts`: `state` de uso único, refresh só em memória, renovação em silêncio, destino de retorno validado), cliente da API de admin (401 → renova e repete uma vez; erros acionáveis), layout celular primeiro e **lista de casas** só leitura. Infra: callback do Cognito aceita o CloudFront do `dev` (+ `localhost` só em dev), saída `DominioDoLogin`, CloudFront Function reescreve `/admin/*`, `publicar.sh` grava `/admin/config.json`. **Verificado por testes (site 247, infra 128) e mutações; não visto num navegador; não implantado** | _pendente_ |
| 39 | 2026-12-24 | 1 | UC-A02 (telas) | **Backoffice, fatia 2 (casas)**: lista com ações (ativar/desativar/reativar em um clique, exclusão com confirmação que exige digitar o nome, aviso de alterações não publicadas) e formulário de criar/editar em abas (identificação, a casa, comodidades, regras, localização). Validação no navegador com o **mesmo** `casaEntradaSchema` do servidor, mensagens traduzidas (`lib/admin/formularioCasa.ts`); erros E1 (slug em uso, com sugestão), E2, E3/E4 (lista do que falta para ativar), E6, E9 (conflito de versão) e E8 (sessão expirada) tratados; rascunho em `localStorage` sem o endereço exato (`lib/admin/rascunhoLocal.ts`). Sem mudança no backend. **Fora desta fatia:** duplicar casa (A2), reordenar arrastando (A3), pré-visualização, botão publicar (UC-A14), abas de fotos e preços. **Verificado por testes (site 357) e 13 mutações barradas; não visto num navegador; não implantado** | _pendente_ |
| 40 | 2026-12-24 | 1 | UC-A03 (telas) | **Backoffice, fatia 3 (fotos)**: aba "Fotos" da casa. Preparo no navegador (EXIF, 1600 px, WebP com fallback JPEG, sempre redesenhada: descarta GPS), envio direto ao S3 com progresso real, concorrência 2, falha e "tentar novamente" por foto (E8), presigned vencido renovado sozinho (E9), descrição obrigatória antes de entrar na galeria, editar texto/legenda ao sair do campo, principal, mover (botões), excluir com confirmação, limite de 40. Gravações em fila e a casa relida a cada alteração (a versão muda). **Infra:** CORS do bucket (só `POST`, só origens do site; testes e snapshot). Sem mudança no backend. **Fora:** arrastar-e-soltar. **Verificado por testes (site 434, infra 130) e 20 mutações barradas; não visto num navegador; CORS ainda não implantado** | _pendente_ |
| 41 | 2026-12-24 | 1 | UC-A04 (telas) | **Backoffice, fatia 4 (preços)**: aba "Preços" da casa. Campos em reais (conversão para centavos sem `float`), validação pela mesma `validarConfigPrecos` do servidor, avisos que não bloqueiam, temporadas e feriados editáveis, simulador com a configuração ainda não salva, reajuste em % com pré-visualização, conflito de versão (409). Fecha o que faltava para ativar uma casa pela interface. 67 testes de lógica e 25 de tela; 16 mutações barradas (uma delas revelou id de campo repetido entre as abas, corrigido) | _pendente_ |
| 42 | 2026-12-25 | 1 | UC-A05 (telas) | **Backoffice, fatia 5 (bloqueios)**: tela `/admin/bloqueios` e link "Bloqueios" no menu. Lista por casa (de hoje a 13 meses) com período, noites e motivo; formulário com casas por marcação (e "Todas as casas"), datas e motivo, que **mostra as noites antes de confirmar** ("→ 6 noites bloqueadas (10, 11, 12, 13, 14, 15)"); aviso de período no passado (A5); conflito (`409`) com a lista do que ocupa cada noite, sem oferecer "ignorar" quando há reserva ou evento externo (RN4), e **"Bloquear só as noites livres"** quando só há bloqueios (A6); um bloqueio por casa com resultado por casa; remoção com confirmação que nomeia casa e datas. `MAX_NOITES_BLOQUEIO` passa para o `shared` (servidor e tela usam o mesmo 60). Sem mudança de comportamento no backend. 83 testes novos (lógica, cliente da API, rota, tela); 21 mutações barradas (uma achou que "fim um dia antes do início" quebraria o cálculo das noites; outra, que resolver uma casa apagava o aviso de outra). **Não visto num navegador; não implantado** | _pendente_ |
| 43 | 2026-12-25 | 2 | UC-P04, P06, P07, P09, A07, A08, A09, A17 | **Pedido pelo WhatsApp, calendário de três estados, fila de espera e aceite pelo admin — sem e-mail** ([ADR-014](../adr/ADR-014-pedido-pelo-whatsapp-e-fila-de-espera.md)). **Backend:** `POST /api/solicitacoes` (canal `SITE`/`WHATSAPP`, cotação recalculada no servidor, prazo 48 h cortado 12 h antes do check-in, transação reserva + noites + contador), `GET`/`POST .../cancelar` por token; `GET .../disponibilidade` devolve `noitesOcupadas` e `noitesReservadas`; `POST /api/fila`, `GET`/`POST .../cancelar`; promoção por ordem de chegada; admin: listar, detalhar, confirmar (com desconto), recusar, cancelar, estender prazo, listar e remover da fila. **Site:** calendário com três estados, formulário que reserva e abre o WhatsApp (o link sem reserva continua se a API falhar), entrada na fila, páginas `/reserva/` e `/fila/` (noindex, sem `Referer`), telas `/admin/reservas` e `/admin/fila`. **Infra:** a `api-publica` passa a escrever, só em `RESERVA#`, `OCUPACAO#`, `ESPERA#` e `ANTIABUSO#` (`dynamodb:LeadingKeys`). **Fora (de propósito):** e-mails, `cron-diario`, reserva manual (A11), pagamento (A10), agenda/painel (A06). Testes: shared 337, backend 346 + 184 de integração (corrida de 8 pedidos e de 5 cliques de confirmação, promoção concorrente), infra 130, site 678. **Não visto num navegador; não implantado (a API do `dev` ainda não tem as rotas novas)** | _pendente_ |
| 44 | 2026-12-28 | 1 | UC-A02, UC-P01 | Novas comodidades na lista fechada: **Ventilador** (`VENTILADOR`) e **Ventilador de teto** (`VENTILADOR_DE_TETO`), independentes entre si e de `AR_CONDICIONADO`. Sem migração de dados. **Não implantado** (exige backend e site juntos, pois o servidor valida a lista) | _pendente_ |
| 45 | 2026-12-29 | 1 | — (infra) | **Primeiro deploy de `prod`**: as seis stacks implantadas à mão (inclui a `cicd`, que cria a role do workflow), variável `AWS_ROLE_ARN` no Environment `prod` e revisor obrigatório ativado. O job de `prod` da release `v1.0.0` falhava por não haver role nem variável. `siteUrl` de `prod` passa a ser a URL do CloudFront (era um placeholder, o que quebrava o login do admin); entra na release seguinte | _pendente_ |
| 46 | 2026-12-29 | 1 | — (infra) | **Domínio próprio**: `dominio`/`zonaId`/`certificadoArn` na configuração, stacks `dns` (zona, implantada) e `certificado` (`us-east-1`), aliases e redirecionamento `www` para a raiz na `cdn`, registros `A`/`AAAA`. Certificado emitido e `CERTIFICADO_ARN` preenchido. Release `v1.0.1` em `prod` e registros DNS criados: **no ar** em `https://fazendarecantodoparaiso.com.br` | _pendente_ |
| 47 | 2026-12-29 | 1 | — (infra, site) | **Node 24 e Astro 7** (issue #26): versão do Node única em `.nvmrc` (usada pelo CI e pelo deploy), Lambdas em `nodejs24.x`, `astro` 7, `@astrojs/preact` 6, `sharp` 0.35. `compressHTML: true` mantém os espaços entre elementos inline (o padrão novo colava os links da home). Texto das 7 páginas geradas idêntico ao anterior. O `npm audit` não acusa mais advisories do próprio `astro` nem do `sharp` da raiz; restam alertas transitivos |
| 48 | 2026-12-30 | 1 | UC-A18 | **Dashboard do administrador especificado** (pedido do proprietário): novo UC na Fase 1, que substitui o painel do UC-A06. Inclui um registro anônimo de procura, para o histórico não se perder com o `ttl`. A **reserva manual (UC-A11) passa da Fase 3 para a Fase 1**, sem e-mail. **Só documentação** | _pendente_ |
| 49 | 2026-12-30 | 1 | UC-A11, UC-A18 | **Reserva manual** (primeira entrega da v1.2.0): `POST` e `PUT /api/admin/reservas`, telas `/admin/reservas/nova` e `/admin/reservas/:id`, edição atômica de datas. **Registro anônimo de procura** gravado em pedido, fila e reserva manual; a `api-publica` passa a escrever também em `DEMANDA`. Testes: shared 363, backend 346 + 199 de integração, infra 138, site 692. **Não visto num navegador; não implantado** | _pendente_ |
| 50 | 2026-12-30 | 2 | UC-A13 | **Configuração geral** (v1.2.0): `GET`/`PUT /api/admin/config`, tela `/admin/config`, páginas `/privacidade`, `/termos` e `/cancelamento`, links no rodapé e no formulário. Textos padrão de privacidade e termos, sem revisão jurídica; política de cancelamento pendente do proprietário. Testes: shared 363, backend 346 + 208 de integração, infra 138, site 697. **Não visto num navegador; não implantado** | _pendente_ |

**Estado em `main` agora:** `0ac79f8` (merge do PR #18, registro de foto).
As entregas 27, 28 e 29 estão em branches próprias, empilhadas (28 nasce de
cima de 27, 29 de cima de 28), ainda não mergeadas. **As quatro stacks de `dev` estão no ar** desde a
entrega 27 (`prod` nunca foi deployado). Quem fez o primeiro login na Hosted UI
e testou as rotas de admin contra a API real foi o proprietário, com o usuário
admin criado fora do código (decisão 50).

---

## O que existe hoje, por pacote

### `packages/shared/` — 337 testes, 100% de cobertura em `dominio/`

| Módulo | Conteúdo |
|---|---|
| `dominio/datas.ts` | Aritmética de datas em `America/Sao_Paulo`: `noitesDe`, `noitesDePeriodoInclusivo`, `dtEndDeCheckout`, `hojeEmSaoPaulo`, `formatarDataPtBr`, `formatarInstanteIso` (ISO 8601 **com offset**, não `toISOString()`) |
| `dominio/precos.ts` | `calcularCotacao` (a mesma função do navegador e do servidor), `validarConfigPrecos` |
| `dominio/disponibilidade.ts` | `verificarDisponibilidade`, `listarNoitesOcupadas`, `noitesOcupadasEm`, `agruparNoitesContiguas`, `validarIntervaloConsulta` |
| `dominio/casas.ts` + `comodidades.ts` | Slug, URL de mapa permitida, completude para ativar, `ehEdicaoDeSlugPermitida` (RN4) — parte pura de UC-A02; tipo `Casa` completo (`Foto`, `Cama`, `Localizacao`, `Distancia`, `StatusCasa`/`ESTADOS_CASA`) — a forma do item `CASA#<id>/META` persistido; `TIPOS_FOTO_ACEITOS`/`LIMITE_FOTOS_POR_CASA`/`TAMANHO_MAX_FOTO_BYTES`/`construirChaveFoto` (RN1–RN3/RN10/RN11 de UC-A03) |
| `dominio/vitrine.ts` | Projeção pública das casas (UC-P01): `projetarCasaResumo`/`projetarCasaDetalhe` montam a resposta **campo a campo** (allowlist — `enderecoCompleto`, `lat`/`lng`, `tokenIcal`, `atualizadoPor` e o resto ficam de fora por construção), `calcularDiariaMinima` ("a partir de", RN3), `ordenarCasasParaVitrine` (RN2), `urlPublicaDaFoto`; tipos `CasaPublicaResumo`/`CasaPublicaDetalhe` |
| `dominio/formato.ts` | `formatarMoeda`, `formatarValorPorNoite` |
| `dominio/configGeral.ts` | Tipo `ConfigGeral` (forma do item completo) e `projetarConfigGeralPublica` — allowlist de RN14 (UC-A13). **Só forma**: a validação de escrita (RN1–RN16) nasce com a Fase 2 |
| `schemas/*.ts` | zod: forma de preço, cotação, disponibilidade e Casa (`casaEntradaSchema`/`casaEdicaoSchema`/`casaArmazenadaSchema`, esta validando o item já persistido; `fotoUploadSchema`/`registrarFotoSchema`, UC-A03) — validação de **forma**, nunca de regra de negócio (essa fica em `dominio/`/no handler) |

**Ainda não construído:** telefone (E.164) e mascaramento de e-mail — propositalmente
adiado para a Fase 2, quando UC-A13/UC-P04/UC-P05 precisarem deles de verdade.

### `backend/` — 346 testes de unidade + 184 de integração (DynamoDB Local)

| Módulo | Conteúdo |
|---|---|
| `handlers/api-publica.ts` | `GET /api/saude`, `GET /api/casas`, `GET /api/casas/{slug}` (UC-P01), `GET /api/casas/{id}/disponibilidade`, `POST /api/cotacao`, `GET /api/config-publica` |
| `handlers/admin-bloqueios.ts` | UC-A05: `criarBloqueioHandler`, `listarBloqueiosHandler`, `removerBloqueioHandler`. Não é ponto de entrada: `api-admin.ts` autentica e roteia para cá |
| `handlers/api-admin.ts` | CRUD completo de casas (UC-A02): `POST`/`PUT`/`GET`/`DELETE /api/admin/casas{,/{casaId}}`, `POST .../{casaId}/status`; `POST .../{casaId}/fotos/upload`, `POST .../{casaId}/fotos`, `PUT .../fotos/ordem`, `PUT`/`DELETE .../fotos/{fotoId}` (UC-A03, completo); `GET`/`PUT .../{casaId}/precos` e `POST .../{casaId}/precos/validar` (UC-A04); `POST`/`GET /api/admin/bloqueios` e `DELETE /api/admin/bloqueios/{id}` (UC-A05) — `exigirAdmin` é chamado antes de qualquer roteamento (RN8) |
| `domain/casas.ts`, `domain/precos.ts`, `domain/datas.ts` | Reexportam de `@recanto/shared` — nunca duplicam lógica |
| `domain/fotos.ts` | **Não** é reexport (UC-A03 é só do backend): `detectarTipoPorMagicNumber` (RN13) e `extrairDimensoes` (RN14, via `image-size`) — puras, testadas com buffers reais, zero mock |
| `lib/db.ts` | Cliente DynamoDB (singleton de módulo), builders de chave, `obterStatusCasa`, `obterCasa`/`listarCasas`/`atualizarCasa`/`alterarStatusCasa`/`excluirCasa`/`existeOcupacaoFutura` (UC-A02, valida forma com `casaArmazenadaSchema`), `obterConfigPrecos` (valida forma com `configPrecosSchema`), `obterConfigGeral` (item completo, com padrão por campo), `consultarOcupacoes` (paginada), `criarCasa` (`TransactWriteItems` com unicidade de slug, RN3), `registrarFoto` (UC-A03: `size(fotos) < :limite` na condição da escrita fecha a corrida do limite de 40, RN1), `substituirFotos` (UC-A03: reordenar/editar/excluir, só com a condição de versão), `listarCasasAtivas`/`obterCasaPorSlug`/`obterConfigPrecosDeCasas` (UC-P01: `BatchGetItem` em lotes de 100, com retentativa de `UnprocessedKeys`), `obterPrecosArmazenados`/`salvarPrecos`/`apagarHistoricoPrecos` (UC-A04: transação preços + histórico + `publicacaoPendente`, versão otimista, histórico podado em 5) |
| `domain/bloqueios.ts` | UC-A05: `calcularNoitesDoBloqueio` (inclusivo, RN1–RN3), `decidirBloqueio` (RN4/RN5/A6), `mensagemDeConflito`, `noitesProprias` (RN8/E9). Puras, só do backend |
| `domain/galeria.ts` | UC-A03 (a rota repete a operação em conflito de versão, `alterarGaleria`): `reordenarFotos` (permutação exata, ordens de 10 em 10 — RN15), `editarFoto` (principal exclusiva — RN7), `excluirFoto` (promove a primeira da ordem — RN9). Puras, não mutam o array recebido |
| `lib/bloqueios.ts` | UC-A05: `consultarOcupacoesDetalhadas` (com `tipo`/`refId`, só para o backoffice), `criarBloqueio`/`removerBloqueio` (`TransactWriteItems`; devolvem `"CONFLITO"` para o handler reler), `obterBloqueio`, `listarBloqueiosDaCasa` (GSI1) |
| `lib/reservas.ts` | Pedido pelo WhatsApp e reservas (ADR-014): `criarReservaPendente` (reserva + N noites condicionais + contador, uma transação; devolve `OK`/`LIMITE_ATINGIDO`/`DATAS_INDISPONIVEIS`/`CONFLITO_TRANSACAO`), `liberarReserva` (recusar/expirar/cancelar: filtra as noites que ainda são da reserva, repete até 3 vezes), `confirmarReserva`, `estenderPrazoDaReserva`, `listarReservas` (GSI1, sem `Scan`), `zerarContadorVencido`, `decrementarPendentes` |
| `lib/fila.ts` | Fila de espera: `entrarNaFila` (limites por e-mail e por casa), `listarFilaDaCasa` (GSI1, ordem de chegada), `encerrarEntrada`, `encerrarFilaDoPeriodo`, `promoverFilaDaCasa` (cada promoção é uma transação que cria a reserva e marca a entrada `PROMOVIDA`) |
| `lib/token.ts` | Token de acesso (32 bytes, base64url), SHA-256, comparação em tempo constante, hash do e-mail |
| `domain/reservas.ts`, `domain/fila.ts` | Máquina de estados, `calcularExpiraEm` (48 h cortado 12 h antes do check-in), `ttl`, limites e sobreposição de períodos da fila |
| `handlers/publica-solicitacoes.ts`, `publica-fila.ts`, `admin-reservas.ts` | Rotas de solicitação e fila (públicas) e de reservas e fila (admin); `api-publica.ts` e `api-admin.ts` só roteiam |
| `lib/markdown.ts` | `renderizarMarkdownSeguro` (UC-P01; depois, e-mails — ADR-007): `markdown-it` com `html: false` + `sanitize-html` com allowlist de tags/atributos/esquemas. `sanitizarHtml` é exportado separado para a camada 2 ser testada sozinha |
| `lib/s3.ts` | Cliente S3 (singleton de módulo): `criarPresignedPostFoto`, `obterMetadadosObjeto` (`HeadObject`), `lerInicioObjeto` (`GetObject` com `Range`, 64 KiB), `apagarObjeto` (UC-A03) — coberto só por teste de integração, mesma convenção de `lib/db.ts` |
| `lib/config.ts`, `lib/http.ts` | Leitura de ambiente (`STAGE`/`VERSAO`), envelope de resposta/erro do contrato, `decodificarCorpo` e `lerCorpoJson` (compartilhados por toda rota que recebe JSON) |
| `lib/auth.ts` (`exigirAdmin`, `criarVerificadorAdmin`) + `lib/erros.ts` (`ErroHttp`) | Verificação do JWT do Cognito (UC-A01) — `aws-jwt-verify`. Consumida por `handlers/api-admin.ts` |
| `test/integracao/` | `disponibilidade.test.ts`, `cotacao.test.ts`, `config-publica.test.ts`, `admin-casas.test.ts`, `admin-fotos.test.ts`, `admin-precos.test.ts`, `admin-galeria.test.ts`, `admin-bloqueios.test.ts`, `vitrine.test.ts` — DynamoDB Local via Docker Compose, cada arquivo com seu próprio nome de tabela (`TABELA`) para rodar em paralelo sem colidir |

**Ainda não construído:** `lib/ses.ts`, `lib/ssm.ts`, `lib/ical.ts`,
`lib/log.ts`; de UC-A04, o histórico
(listar/restaurar), "Reajustar em %" e "Copiar de outra casa"; de UC-A05,
a exportação no `.ics` (Fase 4); `cron-diario.ts`, `cron-ical.ts`, `publicar-conteudo.ts`;
`templates/`. UC-A02 (CRUD de casas) está completo.

### `infra/` — 130 testes (`aws-cdk-lib/assertions`), `dev` deployado

| Stack | Conteúdo |
|---|---|
| `stack-dados` | Tabela única (`PK`/`SK`, GSI1, TTL, `PAY_PER_REQUEST`) + parâmetro SSM `site-url` |
| `stack-auth` | Cognito User Pool (RN1–RN3), App Client (Authorization Code + PKCE, RN4, sem segredo), domínio Hosted UI, grupo `admin` |
| `stack-frontend` (parcial) | Só o bucket S3 (UC-A03: RN10/RN11) — bloqueio público total, TLS obrigatório, SSE-S3, `AbortIncompleteMultipartUpload` em 7 dias. Nome **não fixado** (gerado pelo CDK — bucket é único globalmente, diferente da tabela) |
| `stack-backend` (parcial) | Lambdas `api-publica`/`api-admin` via `lib/constructs/lambda-node.ts` (`lambda.Function` + o bundle que `backend/esbuild.config.mjs` já produz, não `NodejsFunction`); Function URL `NONE` nas duas; IAM por ação explícita, nunca `grantReadData`/`grantReadWriteData` (que incluem `dynamodb:Scan`); a `api-publica` escreve só em `RESERVA#`/`OCUPACAO#`/`ESPERA#`/`ANTIABUSO#` (`dynamodb:LeadingKeys`, decisão 121); S3 da `api-admin` restrito a `midia/casas/*` via `iam.PolicyStatement` direto (`bucket.grant()` não tem escopo de prefixo); env `BUCKET` só na `api-admin` (UC-A03, `lib/s3.ts`) |

Config por stage em `config/dev.ts`/`config/prod.ts` (PITR, deletion protection,
`RemovalPolicy` da tabela e do bucket, retenção de log, `siteUrl` para os
callbacks do Cognito). `siteUrl` de `dev` aponta para `localhost:4321` — a
distribuição CloudFront ainda não existe para dar um domínio real.

**Ainda não construído:** `cron-diario`/`cron-ical`/`publicar-conteudo` em
`stack-backend` (não existe handler escrito para nenhum ainda, nem
EventBridge Scheduler); o resto de `stack-frontend` (CloudFront, ACM,
Route 53, CloudFront Function, OAC — depende da pendência de domínio, 8.1);
`stack-observabilidade` (alarmes, Budgets, SNS). `dev` está deployado
(entrega 27) e `prod` também (entrega 45), ambos com o endereço padrão do CloudFront em `siteUrl`.

### `site/` — 678 testes

Astro 7 (estático) + ilhas Preact, CSS com custom properties, fonte do sistema,
zero script de terceiro. `lib/` concentra a lógica testável: `api.ts` (cliente
com timeout de 10 s, erros classificados, mock), `rotas.ts` (reescrita
`/casas/<slug>` → shell), `whatsapp.ts`, `rotulos.ts`, `formato.ts`, `vitrine.ts`.
Testes de unidade, de contraste (WCAG AA lendo `tokens.css`) e de build (roda o
`astro build` e falha se o mock aparecer no `dist/`). **Não testado em
navegador** (a extensão do Chrome não conectou) **nem com Lighthouse**.

---

## Ferramental que nasceu junto com o código (não é "código do produto", mas sustenta ele)

| Item | Onde | Por quê |
|---|---|---|
| `eslint.config.mjs` (raiz) | Regra `domain` não importa `lib`/AWS SDK, verificada por `eslint-plugin-import` | Era só documentada antes de existir `lib/db.ts`; agora é checada de verdade |
| `docker-compose.yml` (raiz) + `backend/test/esquema.ts` | DynamoDB Local para teste de integração | Testar `Query`/`GetItem`/paginação contra mock não pegaria erro de `KeyConditionExpression` ou de schema de chave |
| `backend/scripts/test-integracao.mjs` | Sobe o Docker, espera a porta responder, roda os testes, derruba o container sempre (mesmo com falha) | `npm run test:integracao -w backend` |
| `backend/test/evento-teste.ts` | Factory de evento de Function URL (payload v2.0) compartilhada entre unidade e integração | Evita que as duas suítes divirjam no formato do evento |

---

## Decisões registradas durante a implementação (que não estavam nos ADRs antes)

Estas não têm ADR próprio porque são pequenas demais, mas ficam aqui para não se
perderem — se um dia pesarem o suficiente, promovem-se a ADR.

1. **Toda data/hora da API pública usa ISO 8601 com offset de `America/Sao_Paulo`**
   (ex.: `2026-10-11T18:04:00-03:00`), nunca `Date.prototype.toISOString()` (que
   devolve UTC). É o que `docs/03-tecnico/03-api-publica.md` já dizia, mas só ficou
   **verdade no código** quando `formatarInstanteIso` nasceu (commit `9e567be`) —
   até então `GET /api/saude` violava a própria convenção.
2. **`domain/` do backend nunca contém lógica própria, só reexporta de
   `@recanto/shared`.** Mantém uma única fonte de regra de negócio e um único ponto
   de importação para a regra de camadas verificar.
3. **Handlers importam zod direto de `@recanto/shared`**, mas funções de domínio
   sempre via `../domain/*`. Parsing de requisição é responsabilidade do handler
   (não é regra de negócio); a regra de camadas só protege `domain/` ↔ `lib/`.
4. **Itens do DynamoDB mais simples (um campo) não são revalidados com zod na
   leitura** (ex.: `status` da casa) — são dados internos, escritos pelo próprio
   sistema. **Itens complexos** (`CASA#<id>/PRECOS`, com temporadas e feriados
   aninhados) **são** validados com o schema zod existente antes de chegar em
   `calcularCotacao`, porque essa função não tem guarda própria contra formato
   inesperado e um item corrompido não pode virar erro de runtime vazando na resposta.
5. **Cada arquivo de teste de integração usa seu próprio nome de tabela**
   (`process.env.TABELA = "recanto-paraiso-test-<nome>"`) — os arquivos rodam em
   paralelo (workers do Vitest) contra o mesmo DynamoDB Local, e nomes compartilhados
   colidem em `CreateTable`.
6. **`vi.useFakeTimers()` em teste que faz I/O real precisa de `{ toFake: ["Date"] }`**,
   nunca a forma sem argumento — o SDK da AWS depende de `setTimeout` internamente
   (retry, keep-alive), e fakear timers globais trava a chamada de verdade.
7. **Campo de `ConfigGeral` sem padrão documentado cai no vazio do próprio tipo**
   (`""`, `[]`, `false`), nunca num valor inventado. Só quatro campos têm "padrão"
   de fato escrito em UC-A13 (`antecedenciaMinimaDias`, `janelaReservaMeses`,
   `horarioCheckin`, `horarioCheckout`); o resto — identidade, contato, política de
   cancelamento, textos legais — é conteúdo do proprietário, `[DEFINIR]` em
   [02 — pendências](./02-pendencias-definir.md), e nenhum desses tem um "certo" de
   sistema para supor.
8. **Uma única `obterConfigGeral()` em `lib/db.ts`, não uma por consumidor.**
   Existia um `obterConfigGeralCotacao()` que só projetava dois campos para
   `POST /api/cotacao`; foi removido em favor de uma função que devolve o item
   completo (com todos os padrões aplicados), e cada chamador pega os campos que
   precisa. Duas funções de leitura da mesma configuração divergiriam nos padrões
   com o tempo — o mesmo raciocínio de "uma função, duas fontes de dados" que já
   vale para `calcularCotacao` entre navegador e servidor.
9. **`CDK_DEFAULT_REGION` não pode decidir a região de nenhuma stack deste
   projeto.** O `cdk` CLI injeta essa variável a partir da região default do
   perfil AWS local (`aws configure get region`), que pode legitimamente ser
   `us-east-1` por preferência pessoal de quem está rodando — e nesse ambiente
   era. Um primeiro `cdk diff` sintetizou e tentou comparar contra `us-east-1`
   antes de isso ser percebido. Corrigido fixando `region: "sa-east-1"` (ADR-011)
   sem fallback de ambiente, mais uma guarda `exigirRegiaoFixa(this.region)` no
   construtor de cada stack que lança se algo reintroduzir a variável. Nenhum
   recurso chegou a ser criado — o erro só afetava `diff`/`synth` (somente leitura).
10. **CDK roda como Node puro, não por um bundler** — é o único pacote do
    monorepo assim, porque o `cdk` CLI executa `node dist/bin/app.js`
    diretamente. `tsconfig.build.json` usa resolução `NodeNext` só para
    `infra/`, o que exige extensão `.js` explícita em todo import relativo do
    pacote, mesmo apontando para um `.ts` — diferente do `Bundler` do resto do
    repo.
11. **`CDKMetadata` e `BootstrapVersion` saem do snapshot de infraestrutura.**
    Mudam com a versão do `cdk` CLI, não com uma decisão nossa — deixá-los
    dentro faria todo `npm update` de `aws-cdk`/`aws-cdk-lib` parecer uma
    mudança de infraestrutura no diff do snapshot.
12. **`Identidade` do admin autenticado carrega só `sub`, não `email`.** O
    pseudocódigo do UC-A01 sugere devolver os dois, mas o access token do
    Cognito (o que o front manda em `Authorization: Bearer`) **não tem** claim
    `email` — isso só existe no ID token. Como o único consumo documentado de
    identidade é log por `sub` (UC-A02: "nenhum conteúdo, só `casaId`, ação e
    `sub` do admin"), não há motivo para verificar o ID token também só por
    isso.
13. **`groups` não vai dentro de `CognitoJwtVerifier.create()`/`.verify()`,
    mesmo a lib aceitando.** Passar `groups: ["admin"]` ali faz um JWT válido
    sem o grupo falhar pelo **mesmo** caminho (mesma exceção) que um JWT
    forjado — os dois caem no mesmo `catch`. Isso perderia a distinção `401`
    (não autenticado) vs. `403` (autenticado, sem permissão) que o próprio
    contrato técnico do UC-A01 exige (E2). `exigirAdmin` verifica a assinatura
    primeiro, só depois confere `cognito:groups` manualmente.
14. **Teste de `lib/auth.ts` sem Cognito real**: `aws-jwt-verify` expõe
    `verificador.cacheJwks(jwks)` exatamente para isso — carrega um JWKS
    (gerado de um par de chaves RSA criado no próprio teste,
    `node:crypto.generateKeyPairSync`) no cache do verificador, e nenhuma
    chamada de rede acontece. Tokens de teste assinados com `jsonwebtoken`
    (devDependency). Mesmo princípio do DynamoDB Local: testar contra a
    biblioteca real, não contra um mock dela.
15. **`dominio/casas.ts` não importa `schemas/casa.ts`, mesmo com o tipo
    `Casa` (entidade persistida) e `CasaEntrada` (corpo validado por zod)
    compartilhando quase todos os campos.** A direção de dependência do
    pacote já era `schemas/` → `dominio/` (`schemas/casa.ts` importa
    `SLUG_REGEX`/`ehUrlDeMapaPermitida`/`tipoCamaSchema` de lá); inverter só
    para esses dois tipos criaria um ciclo. A duplicação de campos entre os
    dois tipos é o custo aceito — igual ao de `ConfigGeral`, que também não
    tem um schema de escrita correspondente ainda. `ESTADOS_CASA` (o array
    `["RASCUNHO", "ATIVA", "INATIVA"]`) saiu de `statusCasaSchema` para
    `dominio/casas.ts` para não duplicar a enumeração em si, só a forma do
    objeto.
16. **O verificador do Cognito em `api-admin.ts` nasce de forma *lazy*, não em
    escopo de módulo.** `criarVerificadorAdmin()` lança de forma síncrona se
    `USER_POOL_ID`/`USER_POOL_CLIENT_ID` não estiverem no ambiente (ver
    decisão 12-14); chamá-la no topo do arquivo quebraria a importação do
    handler em todo teste e no bundle do esbuild, onde essas variáveis não
    existem. `obterVerificadorAdmin()` guarda o resultado num `let` de módulo
    e só constrói na primeira invocação real — o container Lambda ainda
    reaproveita o cache de JWKS entre requisições, só adia a construção para
    quando o ambiente garantidamente já tem as variáveis.
17. **Preços padrão de uma casa nova não têm uma flag `validado` separada.**
    O contrato do UC-A02 menciona "`validado: false`" na criação, mas
    `ConfigPrecos` não tem esse campo — e não precisa: `diariaBaseCentavos: 0`
    já falha `validarConfigPrecos` por conta própria ("a diária base precisa
    ser maior que zero"), o que basta para `avaliarCompletudeParaAtivar`
    (RN7) saber que a casa não está pronta. Inventar um campo fora do tipo
    existente só para replicar uma frase do contrato seria duplicar uma
    informação que o próprio cálculo já produz.
18. **`handlers/api-admin.ts` testado com `exigirAdmin` mockado, tanto na
    unidade quanto na integração.** A verificação real do JWT (assinatura,
    `iss`, `client_id`, `cognito:groups`) já tem cobertura própria e real em
    `test/unit/lib/auth.test.ts` via `cacheJwks`; o teste de integração deste
    handler teria que recriar esse mesmo aparato só para autenticar, sem
    testar nada de autenticação que não esteja testado ali — o que importa
    testar contra o DynamoDB Local de verdade é a transação (`criarCasa`),
    não o `exigirAdmin` por cima dela de novo.
19. **ULID gerado pela biblioteca `ulid` (npm), não por um gerador próprio.**
    `ulidSchema` já documentava "bibliotecas de ULID geram em maiúsculas por
    convenção" antes de existir qualquer gerador — `ulid()` produz exatamente
    o formato de 26 caracteres Crockford base32 que o schema valida, sem
    dependências transitivas.
20. **RN4 ("slug imutável depois da primeira publicação") usa `status !==
    RASCUNHO` como proxy de "já publicada".** O modelo de dados não tem um
    campo dedicado para isso — e não teria como ter, já que "publicar" (UC-A14)
    ainda nem existe. Nenhum fluxo documentado de UC-A02 leva uma casa de volta
    a `RASCUNHO`, então a primeira vez que o status muda é, na prática, a
    primeira vez que a casa pode ter ido ao ar. Registrado como suposição
    explícita em `ehEdicaoDeSlugPermitida` — revisar quando UC-A14 nascer.
21. **`PUT /api/admin/casas/{casaId}` nunca aplica o `status` do corpo.**
    `casaEdicaoSchema` aceita os três valores de status porque o mesmo corpo
    serve à edição — mas isso não significa que `PUT` deva *aplicar* uma
    mudança de status: só `POST .../{casaId}/status` faz isso, e é o único
    lugar que valida RN7 (foto, texto alternativo, preços válidos) antes de
    permitir `ATIVA`. Deixar `PUT` mudar status sem essa validação seria uma
    porta para ativar uma casa incompleta pela rota errada. `PUT` sempre
    preserva o `status` já existente, ignorando o que vier no corpo — mesma
    postura de `POST` ignorando o `status` enviado na criação (RN1).
22. **`obterCasa`/`atualizarCasa` fazem a leitura-antes-da-escrita, mas a
    condição de verdade é sempre da escrita, nunca da leitura.** O handler lê
    a casa existente para saber o slug/status atuais (para decidir RN4 e
    montar o item), mas a proteção contra conflito (E9) é a
    `ConditionExpression: versao = :versaoAnterior` no próprio `PutItem`/
    `TransactWriteItems` — se outra escrita aconteceu entre a leitura e esta
    escrita, a condição falha e o handler nunca chega a usar dados obsoletos.
23. **Mudança de slug na edição reaproveita a transação de `criarCasa`, não
    uma função nova para "criar só o item de slug".** `Delete` do slug antigo
    (sem condição — o item sempre existe, foi criado junto com a casa) +
    `Put` do novo slug (condicionado, RN3) + `Put` da casa (condicionado à
    versão, E9) num único `TransactWriteItems`, com os índices do array
    mapeados de volta ao código de erro certo (`SLUG_EM_USO` vs.
    `CONFLITO_VERSAO`) a partir de `CancellationReasons`.
24. **`POST .../{casaId}/status` nunca aceita `RASCUNHO` como destino.** O UC
    não documenta um fluxo de "voltar a rascunho", e permitir isso quebraria
    a decisão 20: o proxy `status !== RASCUNHO` para "já publicada" (RN4) só
    funciona se nada jamais reverter o status para `RASCUNHO` depois que ele
    mudou pela primeira vez. Sem essa restrição aqui, seria possível desfazer
    RN4 em duas chamadas (status → `RASCUNHO`, depois `PUT` trocando o slug).
    Rejeitado com `400 ENTRADA_INVALIDA`, antes até de ler a casa do banco.
25. **`alterarStatusCasa` incrementa `versao` atomicamente
    (`versao = versao + :um`) em vez de receber uma `versaoAnterior` do
    chamador.** Esta rota não tem o conceito de "versão lida" que `PUT` tem —
    o corpo do contrato é só `{ status }`. Mas **ainda precisa** bater a
    versão, porque senão um `PUT` concorrente que leu a casa um instante
    antes da troca de status passaria sua própria condição de versão
    (inalterada) e sobrescreveria o status de volta ao valor antigo sem
    avisar ninguém — um "lost update" silencioso. Testado de verdade no
    `admin-casas.test.ts` (integração): troca de status, depois `PUT` com a
    versão de antes da troca → `409 CONFLITO_VERSAO`, nunca um `200` que
    desfaz a troca.
26. **`GET /api/admin/casas` paga um `GetItem` de preços por casa**, em vez de
    um `BatchGetItem` ou de guardar `completa`/`temPrecos` no próprio item.
    `completa`/`temPrecos` dependem de preços e fotos, que mudam em outros
    UCs (`PRECOS`, UC-A03) sem passar por este handler — guardá-los
    exigiria recalcular e regravar em toda escrita de preço ou foto, dois
    lugares a mais para esquecer. Calculá-los na leitura é uma função pura
    (`avaliarCompletudeParaAtivar`) sobre dados sempre atuais. O custo é um
    `GetItem` extra por casa na listagem — aceitável com o número de casas de
    uma única fazenda (poucas unidades), não escalaria para um catálogo
    grande, mas não é esse o problema que este projeto tem.
27. **`reservasAtivas` na listagem é hoje sempre `0`, escrito explicitamente,
    não omitido.** Não é um valor inventado: não existe UC-P04/solicitações
    (Fase 2) ainda, então não existe reserva nenhuma em lugar nenhum do
    sistema — `0` é o estado real, não uma suposição. Quando esse UC nascer,
    este campo passa a consultar de verdade (provavelmente via `GSI1` de
    reservas por casa).
28. **`GET /api/admin/casas` não reordena nada em código.** A ordem de
    exibição já é a ordem do `GSI1SK` (`<ordem padded>#<casaId>`) — a mesma
    razão de `indiceOrdemCasas` existir desde a entrega 17. Reordenar em
    memória depois de uma `Query` já ordenada seria trabalho redundante.
29. **`existeOcupacaoFutura` (RN14) é uma verificação real desde já, não um
    placeholder como `reservasAtivas`.** A diferença: `OCUPACAO#<casaId>` já
    é um mecanismo de dados completo (usado por UC-P02/P03 desde a Fase 1);
    só não existe *ainda* nenhum escritor (reserva, bloqueio, iCal) que
    grave um item lá. Checar `SK >= NOITE#<hoje>` com `Limit: 1` é código
    de produção de verdade, não uma suposição — no dia em que UC-P04 ou
    bloqueios nascerem e passarem a escrever `OCUPACAO#`, `DELETE
    /api/admin/casas/{casaId}` já respeita RN14 sem precisar de nenhuma
    mudança. `reservasAtivas` (decisão 27) é diferente: não há mecanismo
    de dados nenhum por baixo, só o número `0` por enquanto.
30. **`DELETE` não apaga fotos do S3 nem ocupações passadas em lote —
    e não é um corte de escopo silencioso.** O próprio UC descreve os dois
    como "best-effort", fora da transação principal. `lib/s3.ts` não existe
    (UC-A03); ocupações passadas hoje são sempre zero, pelo mesmo motivo da
    decisão 29. Quando qualquer um dos dois passar a existir, entra aqui
    como um passo best-effort depois da transação — não muda o contrato
    desta rota, só completa o que ela já promete fazer.
31. **`DELETE` responde `200` com `{ casaId }`, não `204 Nenhum Conteúdo`.**
    O UC não especifica o corpo da resposta. `204` é o convencional em REST
    para exclusão sem corpo, mas `respostaJson`/`respostaErro` sempre
    serializam um corpo — criar uma segunda forma de resposta só para este
    caso não compensava a consistência de toda a API responder sempre o
    mesmo formato `{...}`.
32. **UC-A03 (fotos) revelou que o bucket S3 e a Lambda `api-admin` estão
    acoplados de um jeito que o UC-A01/Cognito não estava.** `lib/auth.ts`
    só precisa de variáveis de ambiente e rede até o JWKS — nenhuma
    permissão de IAM. Já o presigned POST de upload exige que a *role* de
    execução da Lambda tenha `s3:PutObject` etc. no bucket, e isso só existe
    anexado a um recurso Lambda real — que `stack-backend` nunca tinha
    construído. Por isso esta entrega e a próxima constroem bucket e Lambda
    juntos, nessa ordem, em vez de só o bucket.
33. **Nome do bucket não é fixado (`bucketName` omitido), ao contrário da
    tabela DynamoDB.** Nome de bucket S3 é único **globalmente**, entre todas
    as contas AWS que existem — um nome previsível como
    `recanto-paraiso-site-<stage>` arriscaria colidir com o bucket de outra
    conta e falhar o deploy sem aviso prévio. Deixar o CDK gerar o nome
    (incorporando conta, região e stack) remove essa aposta. A tabela não
    tem esse risco: nomes de tabela só precisam ser únicos dentro da conta.
34. **`autoDeleteObjects: true` só em `dev`, nunca condicionado a nada além
    de `retemBucketAoDestruirStack`.** Isso injeta um recurso Lambda
    gerenciado pelo próprio CDK (um custom resource) que esvazia o bucket
    antes do `cdk destroy` — por isso a política do bucket em `dev` tem dois
    `Statement` (TLS obrigatório + a permissão desse custom resource), não
    um só; os testes de segurança usam `Match.arrayWith` por essa razão, não
    um array exato.
35. **`lib/constructs/lambda-node.ts` usa `lambda.Function` + `Code.fromAsset`,
    não `NodejsFunction`** como o documento de infraestrutura sugere.
    `backend/esbuild.config.mjs` já produz `backend/dist/handlers/<nome>.mjs`
    testado e usado pelo próprio `backend/`; deixar o `NodejsFunction`
    rebundlar com seu esbuild interno duplicaria a mesma configuração
    (minify, sourcemap, formato ESM) em dois lugares — exatamente o tipo de
    duplicação que já foi evitada em `domain/` reexportando de
    `@recanto/shared` em vez de reimplementar. Pré-requisito real: `npm run
    build -w backend` antes de `cdk synth`/`deploy` — documentado no
    cabeçalho do arquivo e em `bin/app.ts`.
36. **IAM de `stack-backend` cobre só o que o código de hoje chama, não a
    tabela completa do documento de infraestrutura** (que antecipa
    `ses:SendEmail`, `ssm:GetParameter`, `lambda:InvokeFunction` entre
    Lambdas para `cron-ical`/`publicar-conteudo` — nenhum desses existe
    ainda). Também não usa `table.grantReadData()`/`grantReadWriteData()`:
    esses atalhos do CDK **incluem `dynamodb:Scan`**, que este projeto
    nunca concede a ninguém — por isso cada Lambda recebe sua lista
    explícita de ações via `table.grant(lambda, ...acoes)`.
37. **A ação de IAM `s3:HeadObject` não existe** — a operação `HeadObject`
    da API do S3 é autorizada pela permissão `s3:GetObject` (não há uma
    ação própria). O documento de infraestrutura e o próprio UC-A03 listam
    as duas separadamente; `stack-backend` concede só `PutObject`,
    `GetObject` e `DeleteObject`, e isso já cobre `HeadObject`.
38. **`DIRETORIO_DIST_BACKEND` usa `process.cwd()`, não `import.meta.url`.**
    `infra/lib/stack-backend.ts` (fonte, lido pelo Vitest) e
    `infra/dist/lib/stack-backend.js` (compilado, executado pelo `cdk` CLI)
    têm profundidades diferentes a partir da raiz do monorepo — o mesmo
    `../backend/dist/handlers` relativo a `import.meta.url` resolveria para
    lugares diferentes nos dois contextos. `process.cwd()` não tem esse
    problema: o `cdk` CLI só roda de dentro de `infra/` (onde está
    `cdk.json`) e os testes deste pacote também rodam com `infra/` como
    diretório de trabalho — os dois contextos coincidem.
39. **Esta entrega cobre só o presigned POST (`POST .../fotos/upload`), não
    as outras quatro rotas de UC-A03.** Granularidade igual à de UC-A02 (um
    commit por rota): o registro com verificação de magic number
    (`POST .../fotos`) precisa ler bytes reais do objeto no S3
    (`GetObject`/`Range`) — algo que este bucket de teste ainda não tem
    nenhum objeto para exercitar de verdade — e fica para a próxima entrega.
40. **A chave da foto não leva o "slug da legenda" que
    [07 — Armazenamento de imagens](../03-tecnico/07-armazenamento-de-imagens.md)
    ilustra** (`midia/casas/<casaId>/<fotoId>-<slug-da-legenda>-<hex>.webp`).
    No fluxo real a legenda só é conhecida no registro (passo 6), depois que
    o arquivo já foi enviado para a chave decidida no presigned POST (passo
    4) — não há como incluir no nome, nesse momento, algo que ainda não
    existe. `construirChaveFoto` gera `midia/casas/<casaId>/<fotoId>-<hex>.<ext>`,
    igual ao exemplo do próprio contrato técnico do UC-A03 (que, sem notar,
    já diverge da ilustração do documento 07 pelo mesmo motivo).
41. **`bytes` do corpo de `POST .../fotos/upload` é só informativo — não é
    validado contra o teto de 3 MB (RN3) nesta Lambda.** O próprio documento
    07 lista essa validação como "condição da policy do S3"
    (`content-length-range`), não como passo da Lambda; inventar uma
    validação redundante aqui só criaria um segundo lugar para o teto
    divergir do valor real da policy.
42. **`lib/s3.ts` não tem teste de unidade direto — só de integração**,
    mesma convenção de `lib/db.ts` (nenhum teste de unidade cobre suas
    funções: são I/O puro, cobertas pelo DynamoDB Local). `createPresignedPost`
    não faz chamada de rede (é assinatura local), então o teste de
    integração já roda sem depender de LocalStack ou qualquer S3 real — as
    credenciais fictícias de `vitest.integracao.config.ts`
    (`AWS_ACCESS_KEY_ID=local`) bastam para assinar.
43. **Os nomes de campo que `createPresignedPost` devolve (`Policy`,
    `X-Amz-Signature`...) usam a grafia real da AWS, diferente do exemplo
    minúsculo (`policy`, `x-amz-signature`) do contrato técnico do UC-A03.**
    Não há como configurar essa grafia — é fixa no SDK. Funcionalmente
    equivalente: é exatamente o que o navegador precisa reenviar ao S3, tal
    como veio.
44. **`fotoUploadSchema.contentType` não é mais um `z.enum(TIPOS_FOTO_ACEITOS)`
    — virou `z.string()`.** A entrega 24 colocou a allowlist de RN2 dentro do
    zod, o que fazia SVG falhar como `400 ENTRADA_INVALIDA` (erro de forma)
    quando o contrato técnico pede `422 TIPO_NAO_SUPORTADO` (erro de regra de
    negócio) — exatamente a mistura de camada que o cabeçalho de
    `schemas/comum.ts` já avisa para não fazer. A checagem contra
    `TIPOS_FOTO_ACEITOS` move para o handler, depois da validação de forma.
45. **`domain/fotos.ts` usa a biblioteca `image-size` para extrair
    largura/altura (RN14), em vez de reimplementar à mão o desempacotamento
    de bits do WebP (três codificações de dimensão diferentes — VP8, VP8L,
    VP8X) e o scanner de marcadores do JPEG.** `image-size` tem zero
    dependências, só lê metadados do cabeçalho (nunca decodifica pixel, nem
    precisa do arquivo inteiro) — não é o mesmo tipo de custo/risco de
    adicionar `sharp` (que o ADR e o documento de imagens já rejeitaram por
    custo de Lambda e complexidade de build nativo). A verificação de magic
    number (RN13) continua à mão, como o próprio contrato técnico já
    especifica em código.
46. **`lib/s3.ts#lerInicioObjeto` lê 64 KiB, não os 32 bytes do exemplo do
    contrato técnico.** 32 bytes bastam para o magic number (RN13), mas não
    para extrair dimensões (RN14) de um JPEG real: seus marcadores podem
    incluir segmentos EXIF antes do `SOF0`/`SOF1`/`SOF2`, e o contrato nunca
    detalha quantos bytes a extração de dimensões precisa (só fala do magic
    number). 64 KiB cobre PNG e WebP com folga enorme (cabeçalho nos
    primeiros 24-30 bytes) e cobre o caso real de JPEG. Se mesmo assim
    faltar (um JPEG patológico com mais de 64 KiB de segmentos antes do
    `SOF`), a extração falha e o registro é recusado como
    `ARQUIVO_INVALIDO` — falha fechada, nunca um segundo `GetObject` maior.
47. **RN1 (máximo de 40 fotos) é verificada duas vezes, com propósitos
    diferentes** — mesmo padrão já usado para o upload (decisão não
    numerada, ver `criarUploadFotoHandler`): uma checagem de UX no handler,
    contra a casa já lida (falha antes de gastar `HeadObject`/`GetObject`),
    e a autoritativa, uma condição `size(fotos) < :limite` na própria
    escrita de `lib/db.ts#registrarFoto`. Só a segunda fecha a corrida de
    verdade — duas chamadas concorrentes que leem 39 fotos cada uma passam
    pela checagem de UX das duas, mas só uma consegue escrever (a outra
    recebe `ConditionalCheckFailedException`, e um `GetItem` extra no
    caminho de erro decide se o motivo foi o limite ou um conflito de
    versão). Testado sob concorrência real contra o DynamoDB Local, não só
    com `await` em sequência — mesma exigência de
    docs/03-tecnico/14-estrategia-de-testes.md já aplicada à unicidade de
    slug em `criarCasa`.
48. **A chave da foto no corpo do registro é verificada contra o prefixo
    `midia/casas/<casaId>/` antes de qualquer chamada ao S3.** Sem isso, o
    admin de uma casa poderia registrar a foto já enviada de **outra** casa
    (ambas sob a mesma Lambda/IAM) — um problema de integridade de dados,
    não de permissão entre contas. `chave` é só forma em
    `registrarFotoSchema`, porque o prefixo depende do `casaId` da própria
    URL, que o schema não conhece.
49. **`identidade.sub` de quem registrou a foto não é persistido na própria
    `Foto`** (o tipo não tem um campo `criadoPor` — só `Casa` tem
    `atualizadoPor`). `registrarFoto` grava `atualizadoPor` no **item da
    casa**, mesmo padrão de `alterarStatusCasa`; quem registrou cada foto
    individualmente não é rastreado hoje.
50. **O usuário admin de `dev` nasce por fora do código** (`aws cognito-idp
    admin-create-user` + `admin-add-user-to-group`), coerente com
    `selfSignUpEnabled: false` (UC-A01, RN2). O App Client só aceita
    Authorization Code + PKCE, sem `USER_PASSWORD_AUTH`; para testar a API
    com um token real sem alterar a infra, o login foi feito na Hosted UI com
    um receptor temporário em `localhost:4321/admin/callback` (a callback já
    registrada). O token nunca passou pelo chat.
51. **`concorrenciaReservada` é opcional por stage** e está desligada em `dev`
    e `prod`. A conta tem limite total de 10 execuções e a AWS exige 10 não
    reservadas, então reservar falha o deploy. O limite da conta já é o teto de
    custo; o `custo.test.ts` passou a verificar "o que a config declara", não
    números fixos.
52. **`createRequire` no banner do esbuild.** O AWS SDK traz dependências
    CommonJS; num bundle ESM `require` não existe e a Lambda morre na
    inicialização. Só aparece no bundle real.
53. **`HeadObject` de chave inexistente: 403 vale como "não existe".** Sem
    `s3:ListBucket` o S3 responde 403 em vez de 404. A alternativa
    (conceder `ListBucket`) não foi adotada: não há certeza de que a condição
    `s3:prefix` se aplique a `HeadObject`, e sem ela a Lambda poderia listar o
    bucket inteiro. O custo: um 403 genuíno de IAM também vira "arquivo não
    enviado" — vale reavaliar quando existir `lib/log.ts`.
54. **Contagens do schema de preços aceitam 0** (`minNoites`,
    `minNoitesPadrao`, `maxNoites`, `hospedesInclusos`, `capacidadeMaxima`).
    "Pelo menos 1" é de `validarConfigPrecos`, que responde `422
    CONFIGURACAO_INVALIDA` com a mensagem do UC (E3, E4); o `.positive()` do zod
    dava um `400` genérico. Mesma separação forma/regra da correção da entrega 25.
55. **Teto de sanidade de R$ 100.000,00** (`LIMITE_VALOR_CENTAVOS`) em todo
    valor em dinheiro da configuração, dentro de `validarConfigPrecos` (erro, não
    aviso). Acima do teto o erro é `VALOR_INVALIDO`, não "diária base obrigatória".
56. **Persistência de preços (`salvarPrecos`).** `versao`/`atualizadoEm`/
    `atualizadoPor` vivem no próprio item `PRECOS` (o schema de leitura as
    descarta, então a cotação pública não as vê); item sem `versao` conta como
    `0`. Uma transação grava os preços (condição de versão), o snapshot anterior
    e `publicacaoPendente` na casa — **sem** incrementar a `versao` da casa, para
    não gerar falso `CONFLITO_VERSAO` em quem edita a casa noutra aba. O snapshot
    usa `SK = PRECOS#V#<versao com 6 dígitos>` e não `PRECOS#V#<ISO>` como o UC
    sugere: é monotônico, nunca colide e ordena como número. Não se grava
    snapshot quando o anterior é o padrão zerado (`versao 0`). A poda para 5 é
    "melhor esforço" depois da transação (a próxima escrita poda de novo).
57. **`POST .../precos/validar` responde 200 também para estadia inválida**
    (`erroCotacao`), porque a validação da configuração deu certo; só calcula
    cotação se a configuração não tem erro. `GET .../precos` calcula `valido`/
    `avisos` na leitura — nunca guardados, para não envelhecerem.
    `reservasFuturasAfetadas` é `0` fixo até existir reserva (mesmo critério de
    `reservasAtivas`).
58. **Markdown→HTML com `markdown-it` (`html: false`) + `sanitize-html`.** O
    UC e o ADR-007 pedem "converter e sanitizar com allowlist" sem nomear
    biblioteca; a escolha é de implementação e reversível (um arquivo,
    `lib/markdown.ts`). `html: false` faz HTML cru do admin virar texto
    escapado; a allowlist (`p br strong em ul ol li h2 h3 h4 blockquote hr a`,
    só `href`/`rel`/`target`, esquemas `http https mailto tel`) é a segunda
    camada. `h1` fica de fora (a página já tem o seu) e imagens também (só as
    fotos da casa entram, e a CSP só aceita imagem do próprio domínio). A
    segunda camada é testada **isolada** — com `html: false` a primeira já
    neutraliza quase tudo, e um teste só do fluxo completo nunca provaria que o
    sanitizador funciona.
59. **A resposta pública é montada campo a campo, nunca copiando a `Casa` e
    apagando o que é privado.** Um campo novo na `Casa` continua privado até
    alguém decidir expô-lo (há um teste que injeta um campo extra para provar
    isso). `lat`/`lng` ficam de fora junto com `enderecoCompleto`: coordenadas
    são o mesmo endereço em outro formato (RN8). Risco que **não** é coberto
    por código: um `mapaEmbedUrl` com `bbox` apertado também localiza a casa — é
    escolha do admin ao cadastrar o mapa.
60. **`diariaMinimaCentavos` ignora a diária de fim de semana quando
    `diasFimDeSemana` está vazio** — nesse caso ela nunca é cobrada
    (`calcularCotacao`), e contá-la faria o "a partir de" prometer um preço que
    nenhuma noite tem. Achado relacionado, **não corrigido**: `validarConfigPrecos`
    aceita `diariaFimDeSemanaCentavos: 0` com dias de fim de semana definidos, e
    a cotação cobraria R$ 0,00 nessas noites. Provável erro de cadastro; merece
    ser um erro de validação (decisão do UC-A04, não desta entrega).
61. **404 único para slug inexistente, `RASCUNHO` e `INATIVA`** (E1, E2): mesmo
    corpo e mesmos cabeçalhos, para a resposta não revelar que uma casa fora do ar
    existe. Slug fora do formato (`ehSlugValido`, que inclui o tamanho) nem chega
    ao banco. O teste que provou a falta do limite de tamanho: um slug de 200
    caracteres passava no `SLUG_REGEX` e ia ao `GetItem`.
62. **`BatchGetItem` pede `dynamodb:BatchGetItem` na IAM da `api-publica`**, e
    nenhum teste local acusaria a falta (mesma classe de erro do `403` do S3, entrega
    27). O `seguranca.test.ts` agora afirma que a role pública tem
    `GetItem`/`BatchGetItem`/`Query` e **nenhuma** ação de escrita nem `Scan`.
    A listagem lê todas as casas pelo `GSI1` e filtra `ATIVA` em código — com
    poucas casas por fazenda, um `FilterExpression` não leria menos.
63. **Gestão da galeria grava o array de fotos inteiro, com versão otimista**
    (`substituirFotos`), e tenta de novo em conflito (`alterarGaleria`, no handler).
    A condição de `versao` protege gravações concorrentes dentro do servidor: sem
    ela, duas se sobrescreveriam e a segunda poderia reviver uma foto cujo objeto o
    S3 já apagou. **Não detecta aba desatualizada** — o cliente não envia a versão
    que viu; quem cobre esse caso são as validações do domínio (lista de ordem
    desatualizada → `400`, foto excluída → `404`). O retry (3 tentativas, relendo a
    casa) existe porque o admin salva um campo por vez ao sair do foco (A5): dois
    `PUT` seguidos da mesma aba disputam a mesma versão, e sem retry o segundo
    levaria `409` sem motivo. Reaplicar é seguro porque `domain/galeria.ts` é puro.
    Dois testes falham de verdade quando a proteção é retirada (condição de versão
    removida; tentativas = 1), conferido por mutação. As três rotas respondem com
    a galeria inteira (`{ fotos }`), porque excluir a principal promove outra.
64. **Excluir foto: banco primeiro, S3 depois** (E10). Se o S3 falhar sobra um
    objeto órfão que nada referencia (frações de centavo); na ordem inversa, uma
    falha do banco deixaria a casa apontando para um arquivo inexistente e a
    vitrine mostraria imagem quebrada. O mesmo vale para excluir a casa: o item sai
    primeiro e as fotos são apagadas do S3 em melhor esforço.
65. **`principal: false` na foto principal é aceito** e deixa a casa sem
    principal. O UC não proíbe (RN7 diz "no máximo uma"), a vitrine já abre a
    galeria pela primeira da ordem, e `faltandoParaAtivar` volta a exigir uma
    principal para ativar. Recusar com um erro novo criaria um código fora do
    contrato do UC.
66. **`fotoId` da URL fora do formato ULID dá o mesmo `404` de foto inexistente**,
    sem ir ao banco. `PUT .../fotos/upload` não vira edição de foto por acidente:
    "upload" não é ULID.
67. **Validação em `dev` de UC-A03, UC-A04 e UC-P01** (entrega 31). O que só o
    ambiente real prova, e passou: a permissão `dynamodb:BatchGetItem` na listagem
    pública; privacidade do detalhe (endereço completo, coordenadas, `tokenIcal` e
    `atualizadoPor` ausentes da resposta); HTML do Markdown sem tag `<script>`, sem
    `href`/`src` perigoso e sem handler `on*`; upload real por presigned POST ao S3;
    duas edições simultâneas da mesma foto (`200/200`, o caso do blur duplo); exclusão
    de foto e de casa apagando os objetos do S3 (sem órfãs). Não validado: nada
    disso passa por CloudFront (ainda não existe), então o cache de 300 s foi
    conferido só pelo cabeçalho da resposta.
68. **`npm run deploy:dev` não roda sem terminal interativo quando há mudança de
    IAM**: o CDK pede confirmação e aborta, sem aplicar nada. Em sessão sem TTY
    (como a do Claude Code) o deploy exige `--require-approval never`, e só deve
    ser usado depois de revisar o `cdk diff`. O script do projeto não foi alterado
    de propósito: o padrão de `broadening` interativo continua sendo a proteção
    para o `prod`.

69. **Bloqueio nunca passa por cima de reserva nem de evento externo (RN4), e a
    escrita é que garante isso, não a leitura.** O handler lê as ocupações para
    montar a MENSAGEM do `409` (nomear quem ocupa); a `ConditionExpression` de
    cada noite (`attribute_not_exists(PK)` ou pendência vencida) é a CORREÇÃO sob
    corrida. Se alguém ocupa uma noite entre as duas, a transação cancela, o
    handler relê e responde com os conflitos atuais (até 3 tentativas). Retirando
    a condição, dois testes falham de verdade (a transação que falha no meio e dois
    bloqueios simultâneos que se sobrepõem) — conferido por mutação; o mesmo para a
    condição de dono na remoção.
70. **`ignorarNoitesBloqueadas` (A6/caso 9) só vale para noites que já são de
    OUTRO BLOQUEIO.** O UC fala em "conforme a opção" sem nomear o campo. Reserva e
    evento externo dão `409` sempre, com ou sem a opção, e se todas as noites já
    estão bloqueadas também é `409`: um `201` de bloqueio vazio não serve a ninguém.
    O bloqueio guarda o `inicio`/`fim` pedidos e, em `noites`, só as que ocupa; a
    remoção usa `noites`, não o intervalo.
71. **Remover bloqueio inexistente: `200`, não `404` (E6 contra E7/RN9/caso 15).**
    O UC pede as duas respostas. Sem registro do que já foi removido não dá para
    distinguir "nunca existiu" de "já removido", e o caso de teste pede `200` nas
    duas remoções. Vence a idempotência: `200` com `noitesLiberadas: 0`. O `404`
    fica só para um id que nem tem formato de ULID.
72. **O `409` de reserva ainda não traz o nome do hóspede.** O UC pede
    `hospedeNome` e o link, mas o item `RESERVA#` não existe em código (Fase 2). O
    conflito traz `reservaId` e `status` (`SOLICITADA` se a noite é pendente, senão
    `CONFIRMADA`), o suficiente para o link. Quando UC-P04/UC-A07 gravarem a
    reserva, o handler passa a ler o nome por `BatchGetItem`.
73. **Listagem sem `Scan`, com limite inferior vindo da RN3.** O GSI1 do bloqueio
    ordena por `inicio`; como um bloqueio tem no máximo 60 noites, quem termina em
    `de` começou no mais cedo 59 dias antes — esse é o corte da consulta, e
    `fim >= de` é conferido em código. Sem `casaId`, uma consulta por casa. Sem
    datas, de hoje a 13 meses. O teste cobre o bloqueio que começa antes da janela
    e entra nela.
74. **`lerCorpoJson` saiu de `api-admin.ts` para `lib/http.ts` e `ehUlid` foi para o
    `shared`**, para o arquivo novo de handlers usar sem importar `api-admin.ts`
    (que importa ele: seria circular). Sem mudança de comportamento; os testes
    antigos passaram sem alteração.
75. **O site lê a API viva no navegador** ([ADR-012](../adr/ADR-012-site-consome-api-viva.md)),
    decisão do proprietário. Corta o pipeline `publicar-conteudo`; custa SEO/Open
    Graph por casa e a vitrine fica vazia com a API fora do ar. Documentos 09, 11,
    UC-A14, UC-P01, fases e ADR-001/009 foram anotados.
76. **(Superada em 2026-12-29, entrega 47) Astro 6, não 7**, porque o Node da máquina não
    atendia o Astro 7. Continua valendo: não usar `npm audit fix` sem revisar o resultado, pois
    ele já subiu o `aws-cdk-lib` e quebrou o snapshot da infra.
77. **Detalhe da casa = um shell reescrito.** `/casas/<slug>` → `/detalhe-da-casa/`
    por `reescreverRota` (função pura). Em desenvolvimento vale por um plugin do
    Vite; **em produção depende de uma CloudFront Function que ainda não existe**
    (o CloudFront também não). O shell fica fora de `/casas/` para um slug
    `detalhe` não colidir.
78. **O site importa `@recanto/shared` por subcaminhos** (`/slug`, `/formato`,
    `/datas`) porque o pacote principal carrega o `zod` (~90 KB) para o navegador.
    Regras de slug moveram para `dominio/slug.ts` (reexportadas de `casas.ts`).
79. **Rótulos em pt-BR ficam no site** (`lib/rotulos.ts`), com `satisfies Record<...>`:
    um código novo de comodidade/cama no `shared` sem rótulo quebra o typecheck.
80. **Soft-404 do detalhe recebe `noindex` no cliente** (`lib/seo.ts`) e a config do
    WhatsApp é repetida sozinha 2 vezes e ao voltar para a aba
    (`lib/useConfigPublica.ts`), vindo da revisão do PR #25. Os hooks não têm teste
    automatizado (sem DOM no ambiente de teste); o `definirNoindex` tem.

81. **`PeriodoEspecialPublico` passou a expor `tipo` (`FERIADO`/`TEMPORADA`).** Revisa a
    decisão do `03-api-publica.md` de omiti-lo. No servidor feriado vence temporada
    mesmo com diária menor; sem o tipo, o navegador não reproduz a precedência e o
    valor local diverge do oficial numa estadia que cruza os dois. Mudança aditiva;
    não é dado sensível. Cache de 300 s do detalhe: durante esse tempo o navegador
    pode receber a resposta antiga, sem `tipo` (ver questões abertas).
82. **Cotação local = `calcularCotacao` do `shared` com a config reconstruída da API
    pública** (`configPrecosDePublicos`). Um teste de propriedade (300 casos, com
    feriado e temporada sobrepostos) exige o mesmo total, mínimo e valores linha a
    linha; derrubado por mutação (tratar tudo como temporada). Só o `periodoNome`
    pode diferir num empate exato de diária, porque a lista pública vem reordenada.
83. **Desvios deliberados do texto dos UCs.** (a) UC-P03 A3: com menos noites que o
    mínimo a função devolve ERRO, não cotação, então a tela mostra a mensagem sem o
    detalhamento (o UC pede os dois). (b) UC-P03 A1: sem datas não há "a partir de
    R$ X" no simulador (os valores já estão na tabela ao lado). (c) UC-P02 usa um mês
    por vez, não 2 em telas largas. (d) A ilha do detalhe é `client:only`, não
    `client:visible`.
84. **`happy-dom` como dependência de desenvolvimento do `site`**, para testar a
    interação do simulador (hooks, efeitos, cliques). Não substitui um navegador
    real: foco, layout e toque continuam sem verificação.

---

116. **A V1 não envia e-mail** (pedido do proprietário, para lançar sem esperar o SES). Consequências assumidas: quem entra na fila **acompanha pela página** `/fila/?id=&t=` (o texto manda guardar o link); o admin vê, a cada ação, o aviso "o envio de e-mails ainda não está ativo: avise o hóspede pelo WhatsApp" (`emailEnviado: false`, `avisoEmail`); o aviso do admin sobre novo pedido também não existe, então ele precisa olhar `/admin/reservas`. Os quatro e-mails da fila e os do UC-P04/A07/A08 continuam documentados e pendentes.
117. **A fila é promovida de forma preguiçosa, sem `cron-diario`**: ao cancelar (hóspede), recusar ou cancelar (admin) e quando a pessoa da fila abre a própria página. Uma pré-reserva que vence sem ninguém mexer só libera a fila na próxima visita de quem espera. Isso é suficiente sem e-mail (a pessoa só descobre abrindo a página mesmo) e evita criar Lambda e agendador agora. **O `cron-diario` continua pendente** e passa a ser necessário junto com o e-mail: expirar pendências, promover e avisar sem depender de visita, concluir estadias.
118. **A reserva promovida usa o mesmo ULID e o mesmo token da entrada da fila.** Sem e-mail não há como entregar um token novo, e o servidor só guarda o hash. `GET /api/fila/{id}` de uma entrada `PROMOVIDA` devolve `reservaId` (igual ao `esperaId`), o código e o link do WhatsApp, e a tela leva a `/reserva/?id=&t=` com o mesmo token. `ESPERA#<id>` e `RESERVA#<id>` são itens distintos, então não colidem.
119. **O token de acesso só existe em texto na resposta de criação.** O servidor guarda SHA-256 (`tokenAcessoHash`) e compara em tempo constante. Efeito: o doc de API previa `tokenAcesso` no detalhe do admin "para reenviar o link"; isso é impossível por construção e, sem e-mail, desnecessário. Token errado, ausente ou de outra reserva respondem o **mesmo** `404` (não revela se o id existe).
120. **Contador antiabuso com validade própria.** O item `ANTIABUSO#<hash do e-mail>` guarda `pendentes`, `fila` e `ate` (até quando as pendências valem). Sem job que marque `EXPIRADA`, três pedidos esquecidos travariam o e-mail por dias: ao bater no limite, se `ate` já passou, o contador é apagado e a criação tenta de novo (teste de integração). O e-mail nunca é gravado no contador, só o hash. O contador da fila só baixa quando a pessoa sai, é promovida ou é encerrada; entradas que apenas vencem ficam contadas até o `ttl` de 7 dias do item.
121. **IAM da `api-publica` com escrita restrita por prefixo de chave** (`dynamodb:LeadingKeys` em `RESERVA#*`, `OCUPACAO#*`, `ESPERA#*`, `ANTIABUSO#*`; só `PutItem`, `UpdateItem`, `DeleteItem`, `TransactWriteItems`; leitura sem condição; nunca `Scan`). A API anônima não consegue alterar casa, preços, configuração nem bloqueios. **A condição não foi exercitada contra a AWS real**: o teste de infra confere o desenho da política; a primeira prova é o deploy em `dev`.
122. **`ehConflitoDeTransacao` conta `ConditionalCheckFailed` como "tente de novo"** (serve a quem relê e repete). Para confirmar e estender prazo isso é errado: condição falha em uma noite quer dizer que ela passou a ser de outra reserva (E3), e repetir não ajuda. Nesses dois casos a falha da condição vira `409 DATAS_INDISPONIVEIS` e só `TransactionConflict` vira "tente novamente". Achado pelo teste de integração do E3.
123. **O hóspede só cancela `SOLICITADA`; o admin cancela `SOLICITADA` e `CONFIRMADA`.** A máquina de estados permite os dois, então a restrição do hóspede (UC-P06, RN1) é um parâmetro da liberação (`apenasDe`), conferido também na condição do banco. O primeiro teste de integração mostrou o hóspede cancelando uma reserva confirmada; corrigido.
124. **Criação com antirrobô que "finge sucesso":** honeypot preenchido ou envio em menos de 3 s respondem `201` com um id falso e não gravam nada, para o robô não saber que foi detectado. O limite de 3 pendentes por e-mail devolve `429`.
125. **Admin, o que a V1 deixa de fora do que os UCs descrevem:** `GET /api/admin/reservas` devolve tudo de uma vez (sem `cursor`; o `ttl` apaga o histórico e o volume é pequeno); sem painel nem agenda (UC-A06), sem reserva manual (A11) nem registro de pagamento (A10), sem `reenviar-email`; cancelar não calcula a devolução pela faixa (`valorDevolvidoCentavos`); o fluxo "E2: expirada com datas livres → criar reserva com estes dados" não existe (depende do A11). Confirmar uma pendência **vencida, mas cujas noites ainda são dela**, é permitido (o UC não diz; a condição `refId` já impede roubar noite alheia). O desconto não pode passar das diárias mais o acréscimo de hóspedes.
126. **O WhatsApp montado no servidor e no site é o mesmo código.** `montarUrlWhatsApp`, a mensagem da casa e o código curto da reserva (8 últimos caracteres do ULID) moram em `packages/shared/src/dominio/whatsapp.ts`; `site/src/lib/whatsapp.ts` os reexporta. O link devolvido pela reserva inclui o código; o botão sem reserva continua igual.
127. **O site só usa `normalizarNome/Email/Telefone` (sem `zod`).** Os schemas de entrada ficam no servidor e no admin; o público valida com as mesmas funções puras de `shared/contato`, e o bundle público continua sem `zod` (conferido no build). O autopreenchimento do navegador dispara vários `input` seguidos, então o formulário usa atualização funcional de estado (o teste achou campos apagados por estado antigo).
128. **O token vai em `?t=` nas páginas e na API**, como o contrato pede, com `noindex`, `referrer: no-referrer` e resposta `no-store`; o CloudFront repassa a querystring e obedece ao `Cache-Control` da origem, então estas respostas não são cacheadas. Não sai em log nem na mensagem do WhatsApp.
129. **Verificação e limites desta entrega:** unidade e integração verdes (números na entrega 43), `astro check` sem erros, build gera `/reserva/` e `/fila/`. **Não foi visto num navegador e não roda localmente de ponta a ponta**: o servidor de desenvolvimento aponta para a API do `dev`, que ainda não tem estas rotas. O caminho é implantar em `dev` e validar (como na entrega 31).

130. **Sem e-mail, confirmar uma reserva não apaga a fila** (pedido do proprietário). As entradas ficam `AGUARDANDO` com `datasConfirmadasEm`, o admin as vê primeiro em `/admin/fila` ("Avisar"), avisa pelo WhatsApp e clica "Já avisei", que encerra a entrada. Enquanto isso a entrada não é promovida, mesmo que a reserva confirmada seja cancelada depois, e quem espera vê "datas confirmadas para outra pessoa". A resposta de `confirmar` traz `filaParaAvisar` (substitui `filaEncerrada`). Com o e-mail ativo, volta ao encerramento automático com `FILA_ENCERRADA`.
131. **Entrada na fila e reserva abrem o WhatsApp sozinhos** (aba aberta em branco no clique e levada ao `wa.me` quando a API responde), o telefone tem máscara brasileira e o "reservado" é azul claro. Ver [frontend](../03-tecnico/11-frontend.md).
132. **Reserva manual não segue as regras de venda do site.** Ignora antecedência, janela e mínimo de noites (o negócio já foi fechado), mas mantém capacidade, 60 noites e a mesma condição de noite livre: não atropela um pedido válido.
133. **UC-A11 sem calendário no formulário, sem rascunho e sem criar como `SOLICITADA`.** Ficam para depois; o conflito aparece no envio. As diferenças estão no próprio UC.
134. **v1.2.0 = UC-A11, UC-A13 e UC-A18**, um PR por caso de uso; e-mails na versão seguinte.
135. **UC-A13 na V1 sem histórico de versões, status do SES, FAQ e regras gerais.** As diferenças estão no próprio UC.

## Questões abertas para a próxima entrega

- **Fotos em `public/img/` sem versão no nome.** Ao trocar a foto, o nome é o mesmo; com
  um TTL longo no CloudFront o público continua vendo a antiga até invalidar, e com TTL
  curto rebaixa 56–600 KB a cada visita. Decidir junto com a política de cache do
  CloudFront: hash no nome (o script gera um manifesto que a home lê) ou passo de
  invalidação documentado. Não há CDN ainda, então não é problema hoje.

- **Resposta antiga em cache sem `tipo`.** O detalhe tem `max-age=300`: logo após o
  deploy do backend, um navegador pode ter o JSON sem `tipo`. `configPrecosDePublicos`
  então não acha feriado nem temporada e a cotação local fica sem os períodos
  especiais até o servidor confirmar (e o valor dele vence). Janela de 5 minutos.
- **Calendário e simulador nunca vistos num navegador** (só no DOM simulado).

- **Site sem validação em navegador nem Lighthouse.** O LCP depende de HTML+JS e só
  depois da API; a meta ≥ 90 não foi medida. `PUBLIC_API_PROXY` aponta o dev para a
  Function URL de `dev` (fotos `/midia/*` não carregam sem CloudFront).
- **SEO/Open Graph por casa e `sitemap.xml`** (ADR-012, questões 1 e 2) e o destino do
  UC-A14.
- **Falta o CloudFront** (com a Function de reescrita) para o site ir ao ar.

Nada bloqueando — apenas decisões que valem uma segunda cabeça antes de continuar:

- **Pedir aumento da cota "Concurrent executions" do Lambda** (Service
  Quotas, `sa-east-1`). A conta nasceu com limite 10, o que impede qualquer
  reserva de concorrência (decisão 51). Não bloqueia nada hoje; quando subir,
  preencher `concorrenciaReservada` em `config/dev.ts`/`config/prod.ts`.
- **Objeto órfão no S3 após falha de exclusão** (revisão do PR #22). A exclusão
  do S3 é em melhor esforço e não há reconciliação: um objeto cuja exclusão falhou
  continua alcançável pela URL, sob o prefixo de mídia público. Hoje não há
  registro de qual chave falhou (ainda não existe `lib/log.ts`). Caminhos
  possíveis: regra de ciclo de vida do bucket para chaves sem referência, ou um
  job periódico que compare o bucket com as fotos das casas. Fica para quando o
  logger existir.
- **Excluir uma casa deixa `BLOQUEIO#` e ocupações passadas no banco.** A
  exclusão já recusa quando há ocupação futura (RN14 do UC-A02), mas os bloqueios
  antigos e as noites passadas ficam órfãos. Não afeta nada visível; custa
  centavos. Entra junto com a limpeza em lote que o UC-A02 já previa.
- **`.ics` e cache de 60 s do calendário (RN10, passo 7 do UC-A05).** A
  disponibilidade pública já mostra as noites bloqueadas (testado), mas o
  `.ics` é da Fase 4 e o cache de 60 s depende do CloudFront, que ainda não
  existe.
- **O roteiro de ponta a ponta de `dev` não está no repositório** (ficou num
  script temporário, com login PKCE feito à mão). Vale decidir se vira um teste
  de fumaça versionado, junto com o teste do bundle `dist/`, ou se fica como
  checklist manual por entrega.
- **Teste de fumaça do bundle.** Os dois bugs da entrega 27 só apareciam no
  ambiente real — os testes rodam o TypeScript, não o `dist/`. Vale um teste
  que importe `backend/dist/handlers/*.mjs`.
- **`capacidadeMaxima`/`hospedesInclusos` existem na casa e nos preços**, e
  nada garante que sejam iguais (a cotação usa os dos preços). O UC-A04 não
  diz qual vence; hoje o admin pode divergir os dois sem aviso.
- **Débito de documentação aberto pela correção do UC-P01** (ver "resolvida
  nesta entrega" abaixo): `UC-A14`, [09 — Publicação de conteúdo](../03-tecnico/09-publicacao-de-conteudo.md)
  e [11 — Frontend](../03-tecnico/11-frontend.md) ainda descrevem o site como
  gerado estaticamente a partir de `_dados/*.json`. Precisam ser revisados para
  refletir a API viva antes de `site/` nascer, senão quem implementar o
  frontend parte de um desenho que já não é o decidido.
- **UC-P01: as duas rotas de dados estão prontas** (entrega 29). O "Contrato
  técnico" do próprio UC-P01 continua descrevendo o site estático
  (`_dados/*.json`) — débito de documentação já listado acima, agora mais
  urgente, porque `site/` é o próximo consumidor.
- **Cache da vitrine:** as rotas respondem `Cache-Control: public, max-age=300`,
  mas o CloudFront ainda não existe. Quando nascer, decidir se vale invalidar
  `/api/casas*` ao publicar (UC-A14) ou aceitar até 5 minutos de defasagem.
- **UC-A02 (CRUD de casas) está completo.** Criação, edição, ativação,
  leitura e exclusão prontas (entregas 17-21).
- **UC-A04 (preços): as três rotas do contrato estão prontas** (entrega 28).
  Faltam o histórico (listar/restaurar — o snapshot já é gravado), o reajuste
  em % e a cópia entre casas, que o UC descreve na tela mas sem rota no
  contrato técnico.
- **UC-A03 (fotos): upload e registro prontos** (`POST .../fotos/upload`,
  entrega 24; `POST .../fotos`, entrega 26), sobre a infra das entregas
  22-23. Faltam as outras três: `PUT .../fotos/ordem`, `PUT
  .../fotos/{fotoId}` (edição de legenda/texto alternativo/principal — sem
  upload novo), `DELETE .../fotos/{fotoId}` (apaga do item e do S3, via
  `lib/s3.ts#apagarObjeto`, já existente).

### Resolvidas nesta entrega

- ~~`GET /api/config-publica` emaranhado com UC-A13~~ — resolvido construindo só o
  lado de leitura: `ConfigGeral` como tipo de forma (não o schema de validação de
  escrita, que é RN1–RN16 e nasce com a Fase 2) mais a projeção `projetarConfigGeralPublica`.
  Quando UC-A13 chegar, o tipo já existe e só ganha o schema zod de validação por cima.
- ~~Tensão entre `GET /api/casas`/`GET /api/casas/{slug}` e o UC-P01 estático~~ —
  decisão do proprietário: **o UC-P01 estava desatualizado**. O site consome a
  API viva, não `_dados/*.json` gerado em build. Corrigido o trecho mais
  enganoso do UC-P01 (E4 e o aviso que o acompanhava); o resto do documento e
  os três outros afetados (`UC-A14`, 09, 11) ficam como débito — ver acima.
- ~~UC-A01 com cabeçalho "Fase: 2"~~ — o plano mestre
  ([01 — fases](./01-fases-e-criterios-de-aceite.md)) já listava UC-A01 dentro
  do "Backoffice (mínimo)" da Fase 1; o cabeçalho do próprio UC-A01 e a tabela
  em [02-casos-de-uso/README.md](../02-casos-de-uso/README.md) estavam
  desalinhados com isso. Corrigidos os dois para "Fase 1".
- ~~UC-A02 exige UC-A01, que exige infraestrutura real~~ — decisão do
  proprietário: construir `infra/` (CDK) antes de continuar. Ver a entrega 14
  na tabela e a seção `infra/` acima.
- ~~`lib/auth.ts` do backend ainda não existe~~ — construído (entrega 15):
  `exigirAdmin` verifica o JWT do Cognito do `stack-auth`, com a distinção
  `401`/`403` correta (ver decisão 13) e testado sem Cognito real (decisão 14).
- ~~UC-A02 exige um tipo `Casa` completo que ainda não existe~~ — construído
  (entrega 16): `Casa`, `Foto`, `Cama`, `Localizacao`, `Distancia` e
  `StatusCasa`/`ESTADOS_CASA` em `dominio/casas.ts` (ver decisão 15).
- ~~`lib/auth.ts` existe, mas nenhum handler o usa ainda~~ — construído
  (entrega 17): `handlers/api-admin.ts` nasce com `POST /api/admin/casas`,
  chamando `exigirAdmin` antes de qualquer roteamento (RN8). `lib/db.ts#criarCasa`
  faz a transação de criação (slug, casa, preços padrão) e mapeia a condição
  de slug falhada para `409 SLUG_EM_USO` (ver decisões 16-19).
- ~~UC-A02 só tinha a rota de criação~~ — `PUT /api/admin/casas/{casaId}`
  construído (entrega 18): controle de versão otimista (E9) via
  `ConditionExpression`, `ehEdicaoDeSlugPermitida` (RN4) decidindo se a
  mudança de slug é permitida antes de qualquer escrita, e a mesma
  transação de `criarCasa` reaproveitada para trocar o índice de slug
  quando ele muda (ver decisões 20-23).
- ~~UC-A02 não fechava o ciclo RASCUNHO→ATIVA~~ — `POST
  .../{casaId}/status` construído (entrega 19): valida RN7
  (`avaliarCompletudeParaAtivar`) antes de `ATIVA`, nunca aceita `RASCUNHO`
  como destino (decisão 24, protege a suposição da decisão 20) e incrementa
  `versao` atomicamente para não criar um "lost update" contra um `PUT`
  concorrente (decisão 25).
- ~~UC-A02 não tinha rota de leitura~~ — `GET /api/admin/casas` (lista) e
  `GET .../{casaId}` (detalhe) construídos (entrega 20): a lista calcula
  `completa`/`temPrecos` na hora, via `GSI1` (que já traz a casa inteira,
  sem `GetItem` por item) mais um `GetItem` de preços por casa (decisão 26);
  `reservasAtivas` é `0` até existir reserva de verdade (decisão 27).
- ~~UC-A02 faltava a exclusão~~ — `DELETE /api/admin/casas/{casaId}`
  construído (entrega 21), fechando o CRUD: `existeOcupacaoFutura` (RN14)
  é uma verificação real sobre `OCUPACAO#<casaId>` (decisão 29), não um
  placeholder; a transação apaga casa, preços e slug juntos; limpeza de
  S3 e de ocupações passadas ficam como "best-effort" futuro, como o
  próprio UC já descreve (decisão 30).
- ~~UC-A03 exigia bucket S3 e uma Lambda real para anexar IAM — nenhum dos
  dois existia~~ — os dois construídos (entregas 22-23): bucket em
  `stack-frontend` (decisões 32-34), Lambdas `api-publica`/`api-admin` em
  `stack-backend` com `lib/constructs/lambda-node.ts`, Function URLs `NONE`
  e IAM de privilégio mínimo real, não aspiracional (decisões 35-38).
  Confirmado via `cdk diff` (somente leitura) contra a conta real
  `627010764306`: as quatro stacks criam exatamente os recursos esperados,
  nada além.
- ~~UC-A03 tinha a infra pronta, mas nenhuma rota construída~~ — a primeira
  nasceu (entrega 24): `POST .../fotos/upload`. `lib/s3.ts#criarPresignedPostFoto`
  assina a policy do S3 localmente, sem chamada de rede, por isso testável
  em integração sem LocalStack (decisão 42); a chave vem de
  `construirChaveFoto` (RN10/RN11), que recusa a 41ª foto (RN1) antes de
  gerar qualquer presigned.
- ~~A entrega 24 respondia `400 ENTRADA_INVALIDA` para `contentType` fora da
  allowlist, quando o contrato pede `422 TIPO_NAO_SUPORTADO`~~ — corrigido
  (entrega 25, decisão 44): a checagem de RN2 saiu do `z.enum()` do zod e
  virou regra de negócio no handler, contra `TIPOS_FOTO_ACEITOS`.
- ~~UC-A03 tinha o upload, mas nenhuma forma de registrar a foto de
  verdade~~ — `POST .../fotos` construído (entrega 26): `HeadObject` +
  magic number (RN13) + extração de dimensões via `image-size` (RN14,
  decisão 45), tudo em `domain/fotos.ts`, puro e testado com buffers reais
  (zero mock, zero S3). RN1 (limite de 40) agora é autoritativa na própria
  condição da escrita (`size(fotos) < :limite`, decisão 47), testada sob
  concorrência real — fecha a mesma classe de corrida que a unicidade de
  slug em `criarCasa` já evitava.

## Comandos de referência

```bash
npm test                         # unidade, todos os workspaces
npm run test:coverage            # com cobertura (gate de 95% em dominio/domain/)
npm run test:integracao -w backend  # sobe Docker, roda, derruba
npm run typecheck                # tsc --noEmit, todos os workspaces
npm run lint                     # eslint . (raiz)
npm run build -w backend         # bundle esbuild das Lambdas
npm run synth -w infra           # cdk synth --context stage=dev (local, sem AWS)
npm run diff  -w infra           # cdk diff  --context stage=dev (AWS, somente leitura)
npm run deploy:dev -w infra      # cdk deploy --context stage=dev --all (TOCA a nuvem)
```
85. **Distribuição numa stack `cdn` própria**, e política de leitura do bucket por padrão de ARN. O `backend` depende do bucket (escreve fotos) e a distribuição depende das Function URLs do `backend`; com a distribuição no `frontend` o CDK acusa dependência circular. Consequência assumida: a política do bucket (no `frontend`) libera `distribution/*` da conta, não a distribuição específica. O bucket só tem conteúdo público e continua com `BLOCK_ALL`.
86. **`errorResponses` só para 404.** O doc previa 403 e 404 → `/404.html`, mas a configuração vale para a distribuição inteira e o 403 da API de admin (sem token) perderia o corpo JSON. Com `s3:ListBucket` no OAC o S3 devolve 404 para chave inexistente, então só o 404 precisa ser trocado. O 404 da API também perde o corpo; o site decide só pelo status.
87. **A Function de reescrita duplica as regras de slug** (não importa `@recanto/shared`): o `cdk` roda o JS compilado em `node` puro e o `shared` exporta TypeScript (o `cdk diff` quebrou por isso, os testes não). `funcao-de-rota.test.ts` executa o código real da função e compara com `ehSlugValido`.
88. **Pendências conscientes do CloudFront:** CSP (script inline do Astro exige hash/nonce), cabeçalho `x-origem-cdn` + SSM, domínio próprio/ACM, `siteUrl` do Cognito (hoje `localhost`; só dá para preencher depois que a URL existir) e `og:image` (precisa da URL absoluta).
89. **Deploy por release com OIDC e uma role por stage** ([ADR-013](../adr/ADR-013-deploy-por-release-com-oidc.md)). O doc de infra previa "uma role por conta, compartilhada entre stages"; mudou porque o repositório é público e a role de `dev` não pode alcançar `prod`.
90. **O provedor OIDC do GitHub é importado, não criado.** A conta já tem um (de outro projeto) e a AWS permite um por URL. A role desse outro projeto usa `AdministratorAccess` e confia numa branch específica: não afeta este repositório (o `sub` é exato e as roles são independentes), mas quem comprometer o repositório desse outro projeto ganha administração de TODA a conta, inclusive deste projeto. Vale reduzir essa role.
91. **A stack `cicd` não é implantada pelo workflow** (quem altera a role não pode ser a role) e o `cdk deploy` do workflow lista as stacks de propósito, sem a `cicd`.
92. **Pendências do CI/CD:** configurar no GitHub os Environments `dev`/`prod` (revisor em `prod`, restrição a tags `v*`), a variável `AWS_ROLE_ARN`, a proteção da `main` e a aprovação de workflows de fora; implantar a `cicd` no `dev`; primeira execução real do workflow (permissões da role podem precisar de ajuste fino); um alerta de custo no AWS Budgets (feito no console, para o e-mail não entrar no repositório público); rotina para atualizar os SHAs das actions.
93. **Roteador do backoffice próprio, sem `preact-router`.** O doc previa a biblioteca; são 3 rotas e uma dependência a menos num backoffice com tokens no navegador. Reavaliar com ~10 rotas.
94. **Configuração do login em `/admin/config.json`, gravada pelo `publicar.sh`**, e não em variáveis de build: o build é igual em `dev` e `prod` e roda sem credenciais. A SPA e o script validam o formato do domínio (um arquivo adulterado não pode mandar o admin digitar a senha em outro site). Exigiu `DescribeStacks` da `auth` na role de deploy: a stack `cicd` precisa ser reimplantada à mão antes da primeira release com esta mudança.
95. **`siteUrl` do `dev` agora é a URL do CloudFront** (era `localhost`), mais `urlsLocaisDeLogin: ["http://localhost:4321"]` só em `dev`. Se a distribuição do `dev` for recriada, a URL muda e o login do admin quebra até este valor ser atualizado.
96. **Pendências da fatia 1:** CSP (a defesa real contra XSS com tokens no `sessionStorage`); criar o usuário admin no Cognito (pela CLI, uma vez); ver as telas num navegador real (celular, toque, foco); recarregar a página depois de 1 h pede novo login (refresh token só em memória, decisão do doc 08).
97. **O formulário valida com o schema do servidor.** `casaEntradaSchema` do `shared` roda no navegador (subcaminho `@recanto/shared/casa-schema`), então não existem duas listas de regras. O custo é o `zod` no pacote do admin (medido no build: de 17,8 KB para 132,6 KB, ou de 6,2 KB para 39,4 KB comprimido com gzip; só o admin paga, as páginas públicas não o carregam, conferido no build). Os avisos do `zod` vêm em inglês e são traduzidos em `mensagemDoProblema`; um teste com mutação achou que `positive()` dizia "mínimo é 0" para o zero.
98. **O rascunho local nunca guarda o endereço exato** (`enderecoCompleto`): o `localStorage` fica em disco, num navegador possivelmente compartilhado, e o endereço da fazenda não pode vazar (RN11). Ao restaurar, o campo mantém o valor salvo no servidor, para restaurar nunca apagá-lo. Custo: quem restaura não recupera um endereço digitado e não salvo.
99. **Status e edição têm versões que se cruzam.** `POST .../status` incrementa `versao` no servidor; a tela acompanha essa versão, senão o próximo `PUT` daria falso `CONFLITO_VERSAO`. Coberto por teste.
100. **(Superada: as telas de fotos e preços já existem, fatias 3 e 4.) Enquanto não havia tela de fotos e preços, ativar uma casa pela interface sempre era recusado** (RN7): a tela mostra o que falta e avisa que fotos e preços ainda serão cadastrados ali. As rotas de fotos e preços existem na API, mas não têm tela.
101. **O bucket precisou de CORS** (a stack `frontend` não tinha): sem ele o navegador bloqueia o POST do presigned. Só `POST`, só `siteUrl` + origens locais do `dev`; `prod` nunca aceita `localhost` (teste). Exige reimplantar a `frontend` de cada stage.
102. **A foto só entra na galeria depois de descrita**, ao contrário do fluxo do doc (descrever depois): o servidor recusa texto alternativo vazio (RN5), e um texto provisório faria a casa parecer pronta para ativar sem estar. O arquivo já enviado espera no S3 até o registro; se o admin desistir, vira objeto órfão (invisível, centavos).
103. **Cada alteração de foto muda a `versao` da casa e a API não a devolve**, então a tela relê a casa depois de cada uma e serializa as gravações. Sem isso, salvar o formulário depois de mexer em fotos daria falso conflito (E9). Melhoria possível no backend: devolver a `versao` nas respostas.
104. **Sem arrastar-e-soltar:** o arrastar nativo do HTML não existe em toque, e o celular é o uso principal. Botões "Mover" cobrem teclado e toque. Reavaliar com uma biblioteca de pointer events se pedirem.
105. **Os preços têm versão própria**, separada da da casa: salvar preços não muda `casa.versao` (só marca `publicacaoPendente`), então a aba Preços não causa falso conflito no formulário da casa e vice-versa.
106. **Fim de semana com diária zero**: o domínio (`validarConfigPrecos`) aceita 0, e `calcularCotacao` cobraria essas noites a R$ 0,00. A tela recusa; o servidor ainda aceitaria por chamada direta. Decidir se a regra sobe para o domínio (mexe em testes dos 17 casos de preço, então não foi feito sem perguntar).
107. **Histórico de preços sem tela**: a API grava as 5 versões (RN14), mas não há rota de leitura/restauração. Pendente junto com "Copiar de outra casa".
108. **O conflito de um bloqueio só aparece ao enviar**, não ao escolher as datas (o UC pede "verificado ao escolher"). Não há rota que apenas consulte conflitos sem gravar, e criar uma só para isso seria API nova sem necessidade: o `409` já traz tudo, e a tela preserva o formulário. A contagem de noites, o limite de 60 e a ordem das datas são checados na hora.
109. **O conflito nomeia data, tipo e situação, não o hóspede nem leva a um link.** O servidor devolve `reservaId` e `status`, mas ainda não há reservas (Fase 2) nem tela de reserva para onde ligar. Quando UC-A07 existir, o texto passa a ter o nome do hóspede e o link "Ver reserva".
110. **"Todas as casas" são chamadas em sequência, não uma transação**: cada casa tem o seu bloqueio e o seu resultado. Se uma falha por conflito, as outras seguem e só a que falhou continua marcada no formulário; reenviar nunca repete o que já foi criado. Falha de rede, sessão ou servidor interrompe o envio e marca as restantes como "não enviadas".
111. **A lista mostra de hoje a 13 meses** (o padrão da API), então um bloqueio criado no passado (A5) aparece no aviso depois de criar, mas não na lista. Ainda não feitos: arrastar na agenda (A3, depende do UC-A06), editar como remover + criar (A4) e filtro por casa ou por período.
112. **(Implementado na entrega 43) O clique no WhatsApp com datas escolhidas passa a criar uma pré-reserva** ([ADR-014](../adr/ADR-014-pedido-pelo-whatsapp-e-fila-de-espera.md)): a tela pede nome, telefone e e-mail antes de abrir a conversa e usa a mesma `SOLICITADA` do formulário (`origem = WHATSAPP`, 48 h). O link do WhatsApp continua funcionando sem datas e com a API fora do ar, só que sem reservar. Fase 2. O botão atual (UC-P07, Fase 1) segue sendo um link `wa.me` até lá.
113. **(Implementado na entrega 43) O calendário público terá três estados** (livre, "reservado" = pré-reserva válida, ocupado). Muda o contrato público de disponibilidade: pendentes saem de `noitesOcupadas` para o novo `noitesReservadas`, e a regra R11 deixa de dizer que o público não distingue reserva de bloqueio, mantendo escondidos tipo, motivo e prazo. O backend e o site de hoje não mudaram e **precisam mudar juntos** na Fase 2.
114. **(Implementado na entrega 43, sem e-mail) Fila de espera** ([UC-P09](../02-casos-de-uso/publico/UC-P09-entrar-na-fila-de-espera.md), [UC-A17](../02-casos-de-uso/admin/UC-A17-gerenciar-fila-de-espera.md)), antes descartada no ADR-010: não segura datas, ordem de chegada, promoção automática ao liberar noites, encerramento ao confirmar, aviso por e-mail (`FILA_RECEBIDA`, `FILA_SUA_VEZ`, `FILA_ENCERRADA`, `NOVA_ENTRADA_FILA_ADMIN`). **Os e-mails dependem do domínio e da saída do sandbox do SES e ficaram fora da V1** (decisão 116).
115. **(Seguem valendo, sem resposta do proprietário) Pontos que assumi e precisam de confirmação do proprietário:** promoção automática (em vez de só avisar), limites de 3 entradas por e-mail e 10 por casa, vencimento 12 h antes do check-in e encerrar a fila ao confirmar (ADR-014, "Pontos assumidos").