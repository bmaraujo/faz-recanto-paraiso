# 11 — Frontend

Duas aplicações no mesmo domínio, com objetivos opostos:

| | Site público | Backoffice |
|---|---|---|
| Objetivo | SEO e velocidade no celular 3G | Produtividade do admin |
| Renderização | Casca estática; conteúdo das casas vem da API no navegador ([ADR-012](../adr/ADR-012-site-consome-api-viva.md)) | SPA client-side |
| JavaScript | O mínimo possível, em ilhas | Necessário |
| Indexável | Sim | **Não** (`noindex` + `robots.txt`) |
| Rota | `/`, `/casas/*`, `/reserva/*` | `/admin/*` |

## Stack

| Item | Escolha | Motivo |
|---|---|---|
| Framework | **Astro** | Gera HTML estático por padrão; JS só onde se pede (ilhas) |
| Ilhas interativas | **Preact** | ~4 KB contra ~45 KB do React; API praticamente igual |
| Estilos | CSS com custom properties + poucos utilitários próprios | Um site de 8 páginas não justifica Tailwind no bundle |
| Datas | Funções próprias em `packages/shared` | `date-fns`/`luxon` pesam; precisamos de ~8 funções sobre strings `YYYY-MM-DD` |
| Formulários | HTML nativo + validação com os schemas zod compartilhados | Zero dependência de formulário |
| Backoffice | Preact + roteador mínimo próprio (`lib/admin/rotaDoAdmin.ts` + `useRota`) | Mesma stack das ilhas. Sem `preact-router`: são poucas rotas, e uma dependência a menos num backoffice com tokens no navegador. Reavaliar se passar de ~10 rotas |
| Build | `astro build` | |

> Sem Tailwind é uma escolha deliberada e discutível. O ganho é bundle de CSS menor e
> nenhuma etapa de build extra; o custo é escrever CSS à mão. Como o site tem poucas
> telas e um design definido, o ganho vence. **Se o backoffice crescer, Tailwind
> apenas em `/admin` é uma mudança aceitável** — o CSS do admin não afeta o Lighthouse
> do site público.

## Páginas públicas

| Rota | Conteúdo | Origem |
|---|---|---|
| `/` | Hero, casas em destaque, diferenciais, depoimentos, CTA | casca no build; casas via API |
| `/casas` | Lista de todas as casas ativas, com filtro por capacidade | casca no build; casas via API |
| `/casas/[slug]` | Detalhe: galeria, comodidades, camas, regras, preços, calendário, formulário | um shell no build (`/detalhe-da-casa/`); a URL `/casas/<slug>` é reescrita para ele; conteúdo via API |
| `/localizacao` | Mapa, como chegar, estrada, distâncias, sinal de celular | no build |
| `/reserva/[id]` | Acompanhamento da solicitação | shell estático + dados via API |
| `/regras`, `/cancelamento`, `/faq`, `/privacidade`, `/termos` | Textos legais | no build |
| `/404` | Página de erro | no build |

O formulário de reserva **fica na página da casa**, não em uma página separada: cada
clique a mais é um visitante perdido, e a casa já está escolhida.

## Ilhas interativas

| Ilha | Onde | Responsabilidade |
|---|---|---|
| `Galeria` | `/casas/[slug]` | Lightbox com teclado e gesto de arrastar |
| `Calendario` | `/casas/[slug]` | Busca a disponibilidade, marca noites ocupadas, seleciona intervalo |
| `Cotacao` | `/casas/[slug]` | Recalcula o valor localmente a cada mudança; confirma no servidor no envio |
| `FormularioSolicitacao` | `/casas/[slug]` | Validação, honeypot, `POST`, tratamento de erro |
| `Acompanhamento` | `/reserva/[id]` | Busca com o token, exibe o estado, permite desistir |
| `BotaoWhatsApp` | todas | Flutuante, com mensagem pré-preenchida pelo contexto |

Diretiva de hidratação: `client:visible` para `Galeria` e `Calendario`
(não hidratam até entrar na tela) e `client:load` para `FormularioSolicitacao`.

### `Calendario` — o componente mais importante

```
Requisitos:
- toque confortável no celular (alvos de 44 px)
- noites ocupadas visivelmente indisponíveis, não apenas em cinza claro
- seleção de intervalo em dois toques (check-in, depois check-out)
- mostrar 2 meses no desktop, 1 no celular
- desabilitar datas fora de [hoje + antecedência, hoje + janela]
- feedback imediato: ao selecionar, mostrar a cotação sem esperar o servidor
- acessível por teclado (setas, Enter, Esc) e com rótulos ARIA em pt-BR
- indicar visualmente o mínimo de noites quando a seleção for curta
```

Carregamento: ao hidratar, busca `de = hoje` até `ate = hoje + 3 meses`; ao navegar
para um mês ainda não carregado, busca os 3 meses seguintes e acumula em memória.
Não buscar 13 meses de uma vez — é payload desnecessário no 3G.

Estado de carregamento: o calendário aparece com os dias **desabilitados e um
indicador de carregamento**, nunca com todos habilitados. Mostrar tudo disponível
enquanto carrega faria o usuário selecionar uma data ocupada e tomar um erro.

### `Cotacao` — local e no servidor

```
usuário muda as datas ou os hóspedes
   │
   ├─▶ calcularCotacao(...) de packages/shared  → atualiza a tela na hora (0 ms)
   │
   └─▶ (no envio) POST /api/cotacao → confirma; se divergir, mostra o valor do servidor
```

O cálculo local existe para a tela responder instantaneamente. O servidor é a
autoridade. Divergência entre os dois é **bug**, e deve ser detectada: em `dev`, o
cliente loga um aviso no console quando os valores diferem.

### Pedido pelo WhatsApp e fila de espera (implementado na V1, sem e-mail)

> Implementado em `PedidoDeReserva.tsx`, `AcompanharReserva.tsx`, `AcompanharFila.tsx`,
> `lib/pedido.ts` e nas páginas `/reserva/` e `/fila/` (`noindex`, `referrer: no-referrer`).
> Sem e-mail, quem entra na fila acompanha pela página (o texto pede para guardar o link).
> O formulário usa atualização funcional de estado por causa do autopreenchimento do navegador
> e envia o honeypot `_hp` e o tempo `_t`. O telefone, o nome e o e-mail são normalizados com
> `@recanto/shared/contato` (sem `zod` no bundle público).

Decisão do [ADR-014](../adr/ADR-014-pedido-pelo-whatsapp-e-fila-de-espera.md). Sem datas, ou se a API falhar,
o botão de WhatsApp segue sendo um link `wa.me` (UC-P07).

- **Calendário com três estados:** livre, **reservado** (`noitesReservadas`, cor e legenda
  próprias, não só cor: **azul claro com pontos**, `--cor-reservado`, contra o cinza com hachura do ocupado) e ocupado (`noitesOcupadas`). Se a API falhar, todos ficam
  desabilitados, como hoje. O dia de transição (RN6 do UC-P02) vale para os dois estados.
- **Botão "Falar no WhatsApp" com datas livres** abre um formulário (nome, telefone, e-mail,
  privacidade) e, ao criar a reserva, **abre o WhatsApp sozinho** numa aba nova. Para o
  navegador não bloquear, a aba é aberta em branco no próprio clique de "Reservar e abrir" e
  levada ao `wa.me` quando a API responde; se a API falhar, a aba é fechada. Se mesmo assim o
  navegador bloquear, a confirmação traz o botão "Abrir o WhatsApp". Sem datas, ou se a API
  falhar, o link abre direto. O formulário preserva os dados em caso de erro.
- **Telefone com máscara brasileira** enquanto se digita (`(11) 99999-9999`, ou `(11) 9999-9999`
  para fixo), por `formatarTelefoneBr` (`shared/contato`). Número com `+` é tratado como
  internacional e não recebe máscara. Quem valida e converte para E.164 segue sendo
  `normalizarTelefone`, no navegador e no servidor.
- **Entrar na fila também abre o WhatsApp sozinho**, pelo mesmo mecanismo da reserva (aba aberta
  no clique), com a mensagem de sempre, sem código, porque ainda não há reserva.
- **Datas "reservadas"** trocam "Solicitar reserva" por um bloco com o aviso obrigatório e o
  formulário da fila ([UC-P09](../02-casos-de-uso/publico/UC-P09-entrar-na-fila-de-espera.md)).
- Novas rotas públicas: `/fila/[id]?t=` (estado e "sair da fila"), com shell estático e dados
  pela API, como `/reserva/[id]`.
- O contrato `noitesOcupadas` muda de significado (pendentes saem dele): o cliente `lib/api.ts`,
  `useDisponibilidade` e `lib/calendario.ts` mudam **juntos** com o backend.

## Backoffice (`/admin`)

SPA em Preact, carregada por um `index.html` em `/admin/`, com roteamento client-side.

| Tela | Rota | UC |
|---|---|---|
| Dashboard (**especificado**; hoje `/admin` leva à lista de casas) | `/admin` | [A18](../02-casos-de-uso/admin/UC-A18-dashboard.md) |
| Agenda (calendário) | `/admin/agenda` | A06 |
| Reservas (lista, **implementada**: abas, confirmar, recusar, cancelar, estender prazo; com **Nova reserva** e **Editar**) | `/admin/reservas` | A07, A08, A09 |
| Editar reserva (**implementada**; o detalhe completo fica para depois) | `/admin/reservas/:id` | [A11](../02-casos-de-uso/admin/UC-A11-criar-reserva-manual.md) |
| Nova reserva manual (**implementada**) | `/admin/reservas/nova` | [A11](../02-casos-de-uso/admin/UC-A11-criar-reserva-manual.md) |
| Casas (lista) | `/admin/casas` | [A02](../02-casos-de-uso/admin/UC-A02-gerenciar-casas.md) |
| Casa (nova) | `/admin/casas/nova` | A02 |
| Casa (editar) | `/admin/casas/:id` | A02, A03, A04 |
| Bloqueios | `/admin/bloqueios` | [A05](../02-casos-de-uso/admin/UC-A05-gerenciar-bloqueios.md) |
| Fila de espera (**implementada**) | `/admin/fila` | [A17](../02-casos-de-uso/admin/UC-A17-gerenciar-fila-de-espera.md) |
| E-mails | `/admin/emails` | [A12](../02-casos-de-uso/admin/UC-A12-editar-templates-email.md) |
| Configuração (**implementada**) | `/admin/config` | [A13](../02-casos-de-uso/admin/UC-A13-configuracao-geral.md) |
| Relatório | `/admin/relatorio` | [A15](../02-casos-de-uso/admin/UC-A15-relatorio-ocupacao.md) |
| Canais externos | `/admin/canais` | [A16](../02-casos-de-uso/admin/UC-A16-sincronizar-ical.md) |
| Callback do login | `/admin/callback` | [A01](../02-casos-de-uso/admin/UC-A01-autenticar.md) |

### Padrões obrigatórios do backoffice

| Padrão | Regra |
|---|---|
| **Nunca travar** | Toda ação mostra estado de carregamento no próprio botão; a tela nunca congela |
| **Erro acionável** | Toda falha mostra o que aconteceu e o que fazer, nunca "Erro inesperado" |
| **Confirmação destrutiva** | Cancelar reserva, excluir casa, excluir foto e rotacionar token iCal exigem confirmação que **nomeia o alvo** ("Cancelar a reserva de Maria Silva, 20–23/11?") |
| **Otimismo seletivo** | Reordenar fotos e marcar principal atualizam a tela na hora (baixo risco). Confirmar, recusar e cancelar **esperam** a resposta (alto risco) |
| **Autossalvamento** | Nenhum. Salvar é explícito, com botão. Autossalvar preço é perigoso |
| **Rascunho local** | Formulários longos (casa, template) guardam rascunho no `localStorage` por id, e oferecem restaurar ao reabrir depois de uma queda |
| **Fuso** | Toda data/hora exibida já vem formatada do servidor em `America/Sao_Paulo` |
| **Mobile** | O painel, a agenda e a tela de reserva precisam funcionar bem no celular — é onde o admin decide |

### Formulário de casa (UC-A02)

- **Estado:** tudo texto (é o que o `<input>` entrega; `""` precisa ser diferente de `0`). A
  conversão para o corpo da API e a validação ficam em `lib/admin/formularioCasa.ts`, sem tela.
- **Validação:** o mesmo `casaEntradaSchema` do servidor roda no navegador, com as mensagens
  traduzidas. O servidor continua sendo quem decide; o navegador só evita a ida e volta.
- **Abas:** todas montadas, só uma visível, para trocar de aba não perder o que foi digitado nem o
  foco do erro. Quem tem campo inválido ganha o marcador `●` (e o texto para leitor de tela); depois
  de um envio recusado, a aba do primeiro erro abre e o campo recebe o foco.
- **Rascunho:** `localStorage` por `casaId` (`nova` para casa nova), gravado 500 ms depois da última
  tecla e apagado ao salvar. **Nunca guarda o endereço completo** (RN11).
- **Versões:** o `PUT` envia a `versao` lida; trocar o status pela mesma tela atualiza essa versão.
- **Slug:** sugerido pelo nome até o admin escrever o seu; travado quando a casa deixa de ser rascunho (RN4).

### Fotos da casa (UC-A03)

- **Aba fora do `<form>`:** as fotos são gravadas na hora, uma a uma; Enter numa legenda não pode salvar a casa.
- **Preparo no navegador** (`lib/admin/imagem.ts`): valida tipo/tamanho, aplica a rotação do EXIF, reduz
  para 1600 px e converte para WebP (JPEG se o navegador não souber). A imagem é **sempre redesenhada**,
  o que descarta o EXIF e o GPS; por isso o doc do UC não é seguido em "WebP pequeno pula o preparo".
- **Envio** (`lib/admin/gerenciadorDeUploads.ts`): concorrência 2, estado e "tentar novamente" **por foto**
  (uma falha não derruba as outras); presigned vencido pede outro sozinho, uma vez; progresso real por `XMLHttpRequest`.
- **Descrição antes de entrar na galeria:** o servidor exige o texto alternativo no registro (RN5), então a
  foto enviada espera o admin descrevê-la. O arquivo já está no S3; só falta o registro.
- **Gravações em fila** (`FilaSerial`): registro, edição, ordem e exclusão disputam a versão da casa; vão uma
  por vez, e a casa é relida depois de cada uma para a tela saber a versão nova.
- **Ordem:** botões "Mover para antes/depois" (operáveis por teclado e por toque). Arrastar não foi feito:
  o arrastar nativo do HTML não funciona em celular, que é onde o admin usa isto.

### Preços da casa (UC-A04)

- **Aba fora do `<form>` da casa**, com "Salvar preços" próprio e **versão própria** (a dos preços; salvar não
  muda a versão da casa, só marca `publicacaoPendente`). Só consulta o servidor na primeira vez que a aba abre.
- **Reais na tela, centavos na API** (`lib/admin/formularioPrecos.ts`): "1.250,50" → 125050 por aritmética de
  inteiros, sem `float`. "1.500" é mil e quinhentos (ponto é milhar); texto ilegível é recusado, nunca adivinhado.
  Todo campo de dinheiro tem o prefixo `R$` fixo.
- **Validação = a do domínio.** `validarConfigPrecos` (a mesma do servidor) decide erro e aviso; o arquivo só
  traduz o campo do domínio (`feriados.<id>.diariaCentavos`) para o campo da tela. Erros só aparecem depois da
  primeira tentativa de salvar; avisos (sobreposição, diária mais de 10× a base, período passado) aparecem sempre
  e não bloqueiam.
- **Guarda só da tela:** dias de fim de semana marcados com a diária de fim de semana zerada é recusado. O domínio
  aceita zero, e isso cobraria as noites de fim de semana de graça.
- **Simulador** chama `POST .../precos/validar` com a configuração **da tela** (não salva): o servidor aplica a
  antecedência mínima e a janela reais. Espera 400 ms de pausa na digitação, e resposta antiga nunca sobrescreve a nova.
- **Reajuste em %**: pré-visualização antes/depois de cada diária (base, fim de semana, temporadas, feriados;
  taxas e hóspede extra ficam), `Math.round` em inteiros, faixa de -90% a +200%. Só altera a tela; salvar é outro clique.
- **IDs de período** são gerados ao adicionar (`p-<8 hex>`) e nunca mudam. O doc sugere "slug do nome + ano", mas o
  nome é editável, e um id que muda perde o rastro no histórico.
- **Ids dos campos** de nível superior levam o prefixo `precos.`: `capacidadeMaxima` e `hospedesInclusos` também existem
  na aba "A casa", e id repetido liga rótulo e foco ao campo errado.
- **Ainda não feito** (a API não tem rota): histórico das 5 versões com restauração (RN14, caso 20). Também não
  feito: "Copiar de outra casa" (A4) e rascunho local dos preços (a aba avisa ao fechar com alterações não salvas).

### Bloqueios (UC-A05)

- **Tela única** em `/admin/bloqueios` (link no menu): lista por casa, formulário "Novo bloqueio" e remoção. Depois de
  criar ou remover, o resultado é aplicado na própria lista, sem recarregar. A lista é a da API: de hoje a 13 meses.
- **Convenção inclusiva na tela.** "De 10 até 15" são 6 noites, e a tela escreve isso antes de confirmar
  ("→ 6 noites bloqueadas (10, 11, 12, 13, 14, 15)"; mais de 14 noites viram "de X a Y"; atravessando o mês, cada dia
  leva o mês). É a defesa contra confundir fim inclusivo com check-out.
- **Validação (`lib/admin/formularioBloqueio.ts`)**: fim antes do início, mais de 60 noites (o mesmo
  `MAX_NOITES_BLOQUEIO` do servidor, vindo do `shared`) e motivo de 3 a 200 caracteres aparecem na hora; campo vazio só
  depois da primeira tentativa de enviar, com o foco no primeiro problema. Período que começa no passado é permitido,
  com aviso (A5). O servidor repete tudo.
- **Conflito (`409 DATAS_INDISPONIVEIS`)**: a tela lista o que ocupa cada noite (reserva confirmada/solicitada, outra
  plataforma, já bloqueada), com as 8 primeiras e "e mais N noites". Com reserva ou evento externo no meio **nunca**
  oferece ignorar (RN4). Só quando há apenas bloqueios, e sobra noite livre, aparece "Bloquear só as noites livres"
  (A6), e a tela informa as noites que já estavam bloqueadas.
- **Várias casas (A2)**: marcação por casa e "Todas as casas" (só aparece com mais de uma casa; com uma só, ela já vem
  marcada). Um bloqueio por casa, em sequência; só a casa que falhou continua marcada. Falha de rede, sessão ou servidor
  interrompe e marca as restantes como "não enviadas". Alterar qualquer campo apaga o resultado anterior, que era de
  outro período. Um envio por vez (clique duplo não duplica).
- **Remover** abre a confirmação na própria linha, nomeando casa e datas. A remoção é idempotente no servidor, então
  repetir (outra aba, nova tentativa) conclui.
- **Ainda não feito:** arrastar na agenda (A3, depende da agenda do UC-A06), editar um bloqueio (A4: hoje é remover e
  criar), filtro por casa/período e o link "Ver reserva" no conflito (a tela de reserva não existe).

### Tratamento de erro padronizado

```
401  → renova o token; se falhar, redireciona para o login preservando a rota
403  → "Sua conta não tem permissão." (não deveria acontecer com um admin)
409  → recarrega o recurso e mostra o estado atual:
        "Esta solicitação já foi confirmada por você em 11/10 às 15h30."
422  → marca os campos com erro e mostra as mensagens
429  → "Muitas tentativas. Aguarde um instante."
5xx / rede → "Não conseguimos falar com o servidor." + botão Tentar novamente
timeout (10 s) → mesma mensagem; nunca spinner infinito
```

O caso `409` é o mais importante: com um único admin que pode ter duas abas abertas,
"o estado mudou" é o conflito real do dia a dia, e precisa ser explicado, não só
sinalizado.

**Páginas legais (implementadas):** `/privacidade`, `/termos` e `/cancelamento`, estáticas, com o texto
vindo de `GET /api/config-publica` ([UC-A13](../02-casos-de-uso/admin/UC-A13-configuracao-geral.md)).

## Performance e SEO

### Metas (critério de aceite)

Lighthouse **≥ 90** em Performance, Acessibilidade, Melhores Práticas e SEO, medido em
**mobile** nas páginas `/`, `/casas` e `/casas/[slug]`.

### Como chegar lá

| Técnica | Detalhe |
|---|---|
| JS enxuto | O conteúdo das casas é renderizado no cliente (ADR-012): manter o JS mínimo (sem `zod` no pacote; importar `@recanto/shared/formato`, `/datas`, `/slug`) e medir o LCP |
| Imagem LCP | Primeira foto com `fetchpriority="high"`, `loading="eager"`, `<link rel="preload">` |
| Demais imagens | `loading="lazy"`, `decoding="async"`, `width`/`height` sempre |
| CSS crítico | Inline no `<head>`; o resto assíncrono |
| Fontes | Fonte do sistema. **Zero** webfont — é o maior ganho fácil de LCP |
| JS | Ilhas com `client:visible`; nenhum script de terceiro |
| Analytics | Nenhum por padrão. Se necessário, sem cookie e sem bloquear o render |
| Cache | Assets com hash no nome, 1 ano; `index.html` 60 s |
| Compressão | Brotli/gzip automáticos no CloudFront |

> **Zero webfont** e **zero script de terceiro** são as duas decisões que mais
> sustentam a meta de 90 no mobile. Qualquer pedido de adicionar um widget externo
> (chat, mapa com API, pixel de rede social) precisa ser avaliado contra esse critério.

### SEO

| Item | Implementação |
|---|---|
| `<title>` e meta description | Por página, a partir do conteúdo da casa |
| Open Graph / Twitter Card | Com a foto principal da casa |
| `sitemap.xml` | Gerado no build, só com casas `ATIVA` |
| `robots.txt` | Permite tudo, exceto `/admin/` e `/reserva/` |
| URL canônica | Absoluta, em toda página |
| JSON-LD | `LodgingBusiness` na home; `VacationRental` em cada casa |
| `noindex` | Em `/admin/*` e `/reserva/*` (meta tag, além do `robots.txt`) |
| HTML semântico | `<main>`, `<article>`, `<nav>`, hierarquia de `<h1>`–`<h3>` correta |
| `lang` | `<html lang="pt-BR">` |

> `/reserva/*` precisa de `noindex` **e** `Cache-Control: no-store`: é uma página com
> dados pessoais acessada por URL com token. Indexá-la vazaria dados do hóspede no
> Google.

### Acessibilidade

| Item | Regra |
|---|---|
| Contraste | Mínimo 4,5:1 em texto normal — verificar na paleta rústica, que tende a tons claros |
| Foco | Visível em todo elemento interativo. **Nunca** `outline: none` sem substituto |
| Alvos de toque | Mínimo 44×44 px |
| `alt` | Obrigatório em toda imagem; decorativas com `alt=""` |
| Teclado | Calendário, lightbox e formulário operáveis sem mouse |
| ARIA | Rótulos em pt-BR no calendário (`aria-label="20 de novembro, indisponível"`) |
| Movimento | Respeitar `prefers-reduced-motion` |
| Formulário | `<label>` associado a todo campo; erro ligado por `aria-describedby` |

## Identidade visual

`[DEFINIR]` pelo proprietário: logotipo, paleta e fotos.

Direção proposta (a confirmar): paleta rústica/natural — verdes de mata, terracota,
madeira, areia — com um acento quente para os CTAs. Tipografia do sistema, com peso
alto em títulos. As **fotos** são a identidade; o layout deve sair da frente delas.

Os tokens de cor ficam em `site/src/styles/tokens.css` como custom properties, para
que trocar a paleta seja uma edição de um arquivo.

## Estrutura de arquivos

```
site/
├─ src/
│  ├─ pages/
│  │  ├─ index.astro
│  │  ├─ casas/index.astro
│  │  ├─ casas/[slug].astro
│  │  ├─ localizacao.astro
│  │  ├─ reserva/[...id].astro
│  │  ├─ regras.astro, cancelamento.astro, faq.astro, privacidade.astro, termos.astro
│  │  ├─ 404.astro
│  │  └─ admin/[...rota].astro          shell da SPA
│  ├─ components/
│  │  ├─ publico/     Galeria, Calendario, Cotacao, FormularioSolicitacao, BotaoWhatsApp, CardCasa
│  │  └─ admin/       uma pasta por tela
│  ├─ layouts/        Base.astro, Pagina.astro, Admin.astro
│  ├─ lib/            cliente da API, auth do Cognito, formatação
│  ├─ styles/         tokens.css, base.css
│  └─ data/           dados de exemplo para desenvolvimento offline
└─ public/            favicon, robots.txt, og-default.jpg
```

## Desenvolvimento offline

`site/src/data/exemplo/` traz um `casas.json` e um `config.json` de exemplo.
Com `PUBLIC_API_MOCK=1`, o cliente da API devolve esses dados e simula latência de
300 ms, permitindo trabalhar no frontend sem AWS. Isso é **só para desenvolvimento** e
precisa estar desligado no build de produção (verificado por um teste do build).
