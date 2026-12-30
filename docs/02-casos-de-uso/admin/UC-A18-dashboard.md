# UC-A18 — Dashboard do administrador

| Campo | Valor |
|---|---|
| Ator | Administrador |
| Pré-condições | Autenticado |
| Gatilho | O admin entra no backoffice (`/admin`) |
| Fase | 1 |
| Relacionados | [UC-A05](./UC-A05-gerenciar-bloqueios.md), [UC-A06](./UC-A06-ver-agenda.md), [UC-A07](./UC-A07-confirmar-reserva.md), [UC-A09](./UC-A09-estender-prazo.md), [UC-A17](./UC-A17-gerenciar-fila-de-espera.md), [UC-A15](./UC-A15-relatorio-ocupacao.md) |

**Situação:** implementado (v1.2.0).

### O que a V1 implementa de forma diferente do restante deste documento

| Item | V1 |
|---|---|
| Confirmar, recusar, estender (bloco 2) | São links para `/admin/reservas`; a ação é feita lá |
| Links por casa (bloco 3) | Levam às telas de reservas e fila, sem filtro por casa |
| Gráfico | Do primeiro ao último mês **de estadia** com pedido, a partir de 24 meses atrás, incluindo meses futuros (é onde está a procura no começo) |
| Um bloco falha (E2) | "Tentar novamente" recarrega o painel inteiro. No aviso de período aparece só uma linha |
| Casas que não podem ir ao ar | Casas fora de `ATIVA` a que falta foto, preço, resumo ou descrição |
| Noites livres do aviso | Descontam também os pedidos ainda dentro do prazo |
| Valor do mês | Soma das reservas confirmadas ou concluídas com check-in no mês |

## Objetivo de negócio

É a primeira tela do backoffice. Em segundos o proprietário sabe: o que precisa resolver,
como está cada casa, quem vem a seguir e quando vem um período de muita procura.
Cada informação que pede ação tem um **link direto** para resolvê-la.

## Fluxo principal

1. O admin abre `/admin`.
2. Uma única requisição (`GET /api/admin/painel`) traz os blocos, nesta ordem:

| # | Bloco | Conteúdo | Link |
|---|---|---|---|
| 1 | **Aviso de período movimentado** | Faixa no topo da página, **nunca pop-up**, quando um período de alta procura está a até 60 dias: nome, datas, noites ainda livres por casa | Bloqueios e preços da casa |
| 2 | **Para resolver** | Pedidos a confirmar (prazo mais curto primeiro), entradas da fila a avisar, casas que não podem ir ao ar (sem foto ou preço) | Confirmar, recusar, estender, WhatsApp, tela da fila, tela da casa |
| 3 | **Casas hoje** | Para cada casa: alugada/bloqueada/livre hoje e até quando, próxima locação, pedidos a confirmar e **quantos estão na fila** | Casa, reservas e fila daquela casa |
| 4 | **Próximas locações** | Confirmadas dos próximos 90 dias: casa, datas, noites, hóspede, valor combinado | Detalhe da reserva |
| 5 | **Mês atual** | Noites ocupadas e taxa de ocupação por casa; valor combinado das reservas do mês | — |
| 6 | **Procura por data** | Gráfico histórico (abaixo) | — |

## Fluxos alternativos

| # | Situação | Comportamento |
|---|---|---|
| A1 | Nada a resolver | "Nenhuma pendência." |
| A2 | Nenhuma casa cadastrada | Só o convite para cadastrar a primeira casa |
| A3 | Sem histórico suficiente | O gráfico mostra o que há e informa desde quando os dados são coletados |
| A4 | Período ocupado por bloqueio | Aparece como "Bloqueada", com o motivo; não há hóspede nem valor. Locação fechada por fora deve ser lançada como [reserva manual](./UC-A11-criar-reserva-manual.md) |
| A5 | Celular | Blocos em uma coluna, na ordem acima |

## Fluxos de exceção

| # | Situação | O que o admin vê |
|---|---|---|
| E1 | Falha da API | "Não conseguimos carregar." + Tentar novamente |
| E2 | Um bloco falha | Os outros continuam; o bloco com erro oferece tentar novamente |
| E3 | Sessão expirada | Renova; se falhar, login preservando a rota |

## Regras de negócio

| # | Regra |
|---|---|
| RN1 | Pendentes ordenadas por prazo mais curto; prazo vencido aparece como expirada |
| RN2 | "Hoje", prazos e contagens calculados no **servidor**, em `America/Sao_Paulo` |
| RN3 | "Alugada" = reserva `CONFIRMADA` com `checkin <= hoje < checkout`. Pendente aparece como "aguardando confirmação" |
| RN4 | Valores são o **combinado** (cotação gravada na reserva), em centavos. Não representam dinheiro recebido ([UC-A10](./UC-A10-registrar-pagamento.md)) |
| RN5 | Período movimentado: temporada ou feriado configurado nos preços, ou mês do ano cuja procura histórica seja ao menos **1,5×** a média mensal |
| RN6 | A procura histórica só entra na RN5 com **12 meses** de coleta; antes disso valem só temporadas e feriados |
| RN7 | O aviso aparece com **60 dias** de antecedência e some quando o período termina. 60, 90, 12 e 1,5 são constantes nomeadas no código |
| RN8 | Procura = pedidos de reserva, reservas manuais **e** entradas na fila, por noite pedida, qualquer que seja o desfecho |
| RN9 | Bloqueio não conta como procura |

## Gráfico de procura

- Barras com o total de **noites pedidas por mês de estadia**, nos últimos 24 meses, com
  filtro por casa.
- Ao lado, as **datas mais pedidas** (até 10 noites com mais pedidos).
- SVG próprio, sem biblioteca nem script de terceiro. Traz uma tabela com os mesmos
  números para leitor de tela; não depende só de cor.

## Registro de procura

Pedidos recusados, expirados e cancelados são apagados pelo `ttl` 90 dias depois. Sem um
registro separado, o histórico de procura se perde. Por isso cada pedido, reserva manual e
entrada na fila grava também um item **anônimo e sem `ttl`**
([modelo de dados](../../03-tecnico/02-modelo-de-dados.md)):

- gravado na **mesma transação** do pedido ou da entrada;
- contém só casa, datas, tipo (`RESERVA`/`FILA`), origem (`SITE`, `WHATSAPP` ou `MANUAL`) e data de criação. **Nenhum**
  nome, contato, valor, token ou id que ligue à reserva;
- a `api-publica` passa a poder escrever no prefixo `DEMANDA` (`dynamodb:LeadingKeys`).

> A coleta começa no dia em que isto for implantado; não há como reconstruir o passado.
> Pedidos falsos inflam os números, limitados pelo antiabuso já existente.

## Contrato técnico

`GET /api/admin/painel` — ver [04 — API admin](../../03-tecnico/04-api-admin.md). Somente
leitura, sem `Scan`, `Cache-Control: no-store`. Cada bloco é montado de forma independente
(`Promise.allSettled`) e um bloco com falha volta como `{ "dados": null, "erro": "..." }`.
As regras das RN3 e RN5–RN8 são funções puras em `domain/painel.ts`, testadas antes.

As ações (confirmar, recusar, estender) usam as rotas que já existem.

## Custo

Uma requisição por abertura, com poucas `Query` sobre um volume pequeno. Sem recurso novo
na AWS e sem agregação agendada: os avisos são calculados na leitura.

## Segurança e privacidade

| Item | Tratamento |
|---|---|
| Autorização | JWT com grupo `admin` |
| Dados pessoais | Nome e telefone só nos blocos de pendências e próximas locações |
| Registro de procura | Anônimo, por isso pode ser mantido sem prazo |
| Log | Só a consulta e o `sub` do admin; nunca os dados nem valores |

## Fora do escopo

- Situação de pagamento e receita recebida (dependem do UC-A10, Fase 3).
- Alertas de e-mail não enviado e de calendário externo (Fases 2 a 4).
- Funil e conversão ([UC-A15](./UC-A15-relatorio-ocupacao.md)).
- Aviso por e-mail ou push sobre período movimentado.

## Critérios de aceite

- [ ] `/admin` abre o dashboard; a lista de casas continua em `/admin/casas`.
- [ ] Os blocos chegam em uma requisição e a falha de um não derruba os outros.
- [ ] Cada pendência tem link ou ação que a resolve.
- [ ] A fila e os pedidos a confirmar são contados por casa.
- [ ] O aviso de período movimentado aparece na página, sem pop-up.
- [ ] Pedido e entrada na fila gravam o registro de procura, sem dado pessoal.
- [ ] A procura sobrevive à expiração e à recusa do pedido.
- [ ] Funciona no celular e o gráfico tem alternativa em texto.

## Casos de teste

| # | Cenário | Esperado |
|---|---|---|
| 1 | Check-in hoje | Casa "alugada" |
| 2 | Check-out hoje, sem outra reserva | Casa "livre" |
| 3 | Pedido pendente para hoje | "Aguardando confirmação", não "alugada" |
| 4 | Duas pessoas na fila da casa | Contador 2 |
| 5 | Feriado em 59 dias / em 61 dias | Com aviso / sem aviso |
| 6 | 11 meses de histórico com um mês muito pedido | Sem aviso por histórico |
| 7 | 12 meses, mês com 1,5× a média | Aviso |
| 8 | Pedido recusado | Continua contando na procura |
| 9 | Item de procura inspecionado | Sem nome, contato, valor ou `reservaId` |
| 10 | Falha ao montar o gráfico | Demais blocos renderizam |
| 11 | Requisição sem JWT | `401` |
