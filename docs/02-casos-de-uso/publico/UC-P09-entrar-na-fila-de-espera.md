# UC-P09 — Entrar na fila de espera

| Campo | Valor |
|---|---|
| Ator | Interessado (visitante anônimo) |
| Pré-condições | Casa `ATIVA`; as noites escolhidas estão **livres ou "reservadas"** (nenhuma "ocupada"), e **ao menos uma** está "reservada" |
| Gatilho | O visitante seleciona no calendário datas que incluem noites "reservadas" |
| Fase | 2 |
| Relacionados | [ADR-014](../../adr/ADR-014-pedido-pelo-whatsapp-e-fila-de-espera.md), [UC-P02](./UC-P02-consultar-disponibilidade.md), [UC-P04](./UC-P04-solicitar-reserva.md), [UC-P07](./UC-P07-contato-direto.md), [UC-A17](../admin/UC-A17-gerenciar-fila-de-espera.md) |


> **Implementação (V1):** entregue **sem e-mail** (entrega 43 do [progresso](../../06-planejamento/03-progresso-de-implementacao.md)). Onde este documento fala em e-mail, vale o que está dito em [ADR-014](../../adr/ADR-014-pedido-pelo-whatsapp-e-fila-de-espera.md) e nas decisões 116–128: o admin avisa pelo WhatsApp e a tela mostra o aviso.

## Objetivo de negócio

Uma data "reservada" é um pedido ainda **sem decisão**: o proprietário pode confirmar ou
o pedido pode cair em horas. Em vez de o visitante desistir, ele **entra na fila**: se
as datas voltarem a ficar livres, ele é o próximo.

A fila **não segura datas** e **não é uma reserva**. O visitante precisa entender isso
**antes** de entrar.

## Fluxo principal

1. No calendário ([UC-P02](./UC-P02-consultar-disponibilidade.md)), o visitante escolhe datas que
   incluem noites "reservadas" (cor própria, legenda "reservado, aguardando confirmação").
2. A tela troca o botão de reservar por um bloco **"Estas datas estão reservadas, aguardando
   confirmação"**, com o **aviso obrigatório**:
   - "Isto **não é uma reserva**."
   - "As datas ainda não estão suas. Se a primeira reserva **não se efetivar**, reservamos para
     você (por 48 h) e avisamos por e-mail."
   - "Se ela for confirmada, avisamos que as datas não estão mais disponíveis."
3. O visitante preenche **nome, e-mail e telefone**, marca "Li o aviso" e o aceite da privacidade.
4. Clica em **"Entrar na fila"** (botão desabilitado enquanto envia).
5. `POST /api/fila`.
6. O servidor valida, confere que as noites continuam livres-ou-reservadas, recalcula a
   cotação, grava a entrada e responde `201`.
7. A tela mostra "Você está na fila", a posição, o resumo, o link `/fila/<id>?t=<token>`
   (para sair da fila) e o botão de WhatsApp ([UC-P07](./UC-P07-contato-direto.md)).
8. O sistema envia `FILA_RECEBIDA` ao visitante e `NOVA_ENTRADA_FILA_ADMIN` ao admin.

## Quando a vez chega (sistema, sem ator humano)

Disparado sempre que noites são liberadas ([UC-A08](../admin/UC-A08-recusar-ou-cancelar-reserva.md) recusar/cancelar,
[UC-P06](./UC-P06-cancelar-solicitacao.md) desistir, expiração no `cron-diario`):

1. Lê as entradas `AGUARDANDO` da casa, **em ordem de chegada**.
2. Para cada uma cujas noites agora estão **todas livres**, tenta criar a pré-reserva
   (a mesma transação do [UC-P04](./UC-P04-solicitar-reserva.md), `origem = FILA`, 48 h).
3. Se a transação passa: a entrada vira `PROMOVIDA` e o visitante recebe `FILA_SUA_VEZ`
   (prazo, link de acompanhamento, WhatsApp); o admin recebe `NOVA_SOLICITACAO_ADMIN`.
4. Se alguma noite ainda não está livre, a entrada **continua** `AGUARDANDO`.
5. Entradas seguintes cujas noites agora conflitam com a promovida ficam como estão
   (voltam a esperar, agora atrás da nova pré-reserva).

## Quando a fila se encerra

> **V1 (sem e-mail):** ao confirmar, a fila **não é encerrada**. As entradas das mesmas noites ganham `datasConfirmadasEm` e continuam `AGUARDANDO`, marcadas como **"precisa avisar"**: não são promovidas, a página de quem espera mostra que as datas foram confirmadas para outra pessoa (sem posição) e o admin as vê primeiro em `/admin/fila`. O admin avisa pelo WhatsApp e clica **"Já avisei"** (`DELETE /api/admin/fila/{id}` → `ENCERRADA`, vaga do e-mail liberada). A resposta de confirmar traz `filaParaAvisar` (quantas), não `filaEncerrada`. Com o e-mail ativo, volta ao descrito abaixo.

| Situação | Estado da entrada | E-mail |
|---|---|---|
| O admin **confirma** a reserva das datas ([UC-A07](../admin/UC-A07-confirmar-reserva.md)) | `ENCERRADA` | `FILA_ENCERRADA` ("as datas foram confirmadas para outra pessoa") |
| O check-in chega a menos de 12 h | `EXPIRADA` | `FILA_ENCERRADA` |
| O visitante sai da fila (link do e-mail) | `CANCELADA` | — |
| O admin remove a entrada ([UC-A17](../admin/UC-A17-gerenciar-fila-de-espera.md)) | `CANCELADA` | `FILA_ENCERRADA` |

## Fluxos alternativos

| # | Situação | Comportamento |
|---|---|---|
| A1 | Todas as noites escolhidas estão **livres** | Não há fila: o fluxo normal de reserva ([UC-P04](./UC-P04-solicitar-reserva.md) ou WhatsApp) |
| A2 | O visitante prefere falar com o proprietário | Botão de WhatsApp com a mensagem de interesse nas datas (não cria nada) |
| A3 | As noites escolhidas misturam livres e "reservadas" | Entra na fila pelo período **inteiro**; as livres não ficam seguradas |
| A4 | Visitante já está na fila para as mesmas datas | `409`; a tela mostra a entrada existente |
| A5 | Visitante pede para sair | Link `/fila/<id>?t=` → "Sair da fila" → `CANCELADA` |

## Fluxos de exceção

| # | Situação | Resposta | O que o usuário vê |
|---|---|---|---|
| E1 | Campo inválido | `400 ENTRADA_INVALIDA` | Campos marcados |
| E2 | Alguma noite virou "ocupada" (confirmada ou bloqueada) | `409 DATAS_INDISPONIVEIS` | "Estas datas não estão mais disponíveis." Calendário atualiza |
| E3 | **Todas** as noites ficaram livres | `409 DATAS_LIVRES` | "Estas datas ficaram livres! Reserve agora." e leva ao fluxo normal |
| E4 | Limite de entradas por e-mail | `429 LIMITE_FILA` | "Você já está em 3 filas. Fale com a gente pelo WhatsApp." |
| E5 | Fila da casa cheia (10) | `429 FILA_CHEIA` | "A fila destas datas está cheia. Fale com a gente pelo WhatsApp." |
| E6 | Honeypot ou formulário rápido demais | `201` falso | Tela de sucesso; nada é gravado |
| E7 | Falha no e-mail | `201` | Sucesso + "Guarde este link." |
| E8 | Rede/timeout | — | "Não conseguimos enviar. Tente novamente ou fale pelo WhatsApp." Dados preservados |

## Regras de negócio

| # | Regra |
|---|---|
| RN1 | A fila **não segura noites** e não é uma reserva |
| RN2 | Só entra quem escolhe noites **livres ou "reservadas"**, com ao menos uma "reservada" |
| RN3 | Ordem **de chegada** (`criadoEm`) |
| RN4 | A promoção é feita pelo **servidor**, em ordem, pela mesma transação do UC-P04 (`origem = FILA`); a cotação é **recalculada** na hora |
| RN5 | Promoção não ocorre se alguma noite não estiver livre; a entrada continua aguardando |
| RN6 | O visitante **sempre é avisado**: ao entrar, na vez e no encerramento |
| RN7 | Máximo de **3 entradas aguardando por e-mail** e **10 por casa**; `ANTIABUSO` com contador próprio |
| RN8 | A entrada vence 12 h antes do check-in |
| RN9 | O aviso de "não é uma reserva" é **obrigatório** (campo `aceiteAviso: true`) e registrado com data/hora |
| RN10 | A posição mostrada é a de chegada entre as entradas **do mesmo período sobreposto** |
| RN11 | Promover cria a pré-reserva **sem** o aceite de termos novo; o aceite foi dado ao entrar |

## Contrato técnico

Ver [API pública](../../03-tecnico/03-api-publica.md#post-apifila): `POST /api/fila`,
`GET /api/fila/{esperaId}?t=` e `POST /api/fila/{esperaId}/cancelar?t=`.

Armazenamento: item `ESPERA#<esperaId>` (ver [modelo de dados](../../03-tecnico/02-modelo-de-dados.md)).
Concorrência da promoção: [05 — Concorrência](../../03-tecnico/05-concorrencia-e-idempotencia.md#promover-a-fila-de-espera).

## Segurança e privacidade

- Mesmas proteções do UC-P04: honeypot, tempo mínimo, validação no servidor, limite por e-mail (hash).
- O `token` do link `/fila/<id>?t=` só volta uma vez; não vai para WhatsApp nem para log.
- Logs sem e-mail/telefone (mascarados).
- Nome e contato da fila só aparecem ao admin autenticado.

## Critérios de aceite

- [ ] Datas "reservadas" mostram o aviso e exigem a leitura antes de entrar na fila.
- [ ] Datas livres nunca levam à fila (`409 DATAS_LIVRES`).
- [ ] Datas "ocupadas" não permitem fila.
- [ ] A fila não aparece como ocupação no calendário.
- [ ] Recusar/cancelar/expirar/desistir promove o primeiro da fila e envia `FILA_SUA_VEZ`.
- [ ] Confirmar a reserva encerra a fila daquelas noites e envia `FILA_ENCERRADA`.
- [ ] A promoção respeita a ordem de chegada, mesmo com duas liberações simultâneas.
- [ ] Duas promoções concorrentes para as mesmas noites: uma vence, a outra segue aguardando.
- [ ] Sair da fila não envia e-mail e não promove ninguém.
- [ ] Limites de 3 por e-mail e 10 por casa.
- [ ] O WhatsApp continua disponível na confirmação.

## Casos de teste

| # | Cenário | Esperado |
|---|---|---|
| 1 | Entrar na fila com datas "reservadas" | `201`, posição 1, `FILA_RECEBIDA` |
| 2 | Entrar com datas livres | `409 DATAS_LIVRES` |
| 3 | Entrar com datas "ocupadas" | `409 DATAS_INDISPONIVEIS` |
| 4 | Duas entradas, a primeira pré-reserva é recusada | Primeira entrada `PROMOVIDA`, segunda `AGUARDANDO` |
| 5 | A primeira pré-reserva expira | Promoção pelo `cron-diario` |
| 6 | O admin confirma a primeira | Entradas `ENCERRADA`, `FILA_ENCERRADA` enviado |
| 7 | Períodos sobrepostos parcialmente | Promove só quem tem **todas** as noites livres |
| 8 | Promoção falha por corrida | Entrada continua `AGUARDANDO` |
| 9 | 4ª entrada do mesmo e-mail | `429 LIMITE_FILA` |
| 10 | Sair da fila | `CANCELADA`, sem e-mail |
| 11 | Check-in a menos de 12 h | Entrada `EXPIRADA` |
| 12 | Honeypot preenchido | `201` falso, nada gravado |
