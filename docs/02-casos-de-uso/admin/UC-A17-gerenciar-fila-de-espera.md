# UC-A17 — Acompanhar a fila de espera

| Campo | Valor |
|---|---|
| Ator | Administrador |
| Pré-condições | Autenticado |
| Gatilho | O admin abre uma reserva pendente, a agenda ou `/admin/fila`, ou recebe `NOVA_ENTRADA_FILA_ADMIN` |
| Fase | 2 |
| Relacionados | [ADR-014](../../adr/ADR-014-pedido-pelo-whatsapp-e-fila-de-espera.md), [UC-P09](../publico/UC-P09-entrar-na-fila-de-espera.md), [UC-A06](./UC-A06-ver-agenda.md), [UC-A07](./UC-A07-confirmar-reserva.md), [UC-A08](./UC-A08-recusar-ou-cancelar-reserva.md) |


> **Implementação (V1):** entregue **sem e-mail** (entrega 43 do [progresso](../../06-planejamento/03-progresso-de-implementacao.md)). Onde este documento fala em e-mail, vale o que está dito em [ADR-014](../../adr/ADR-014-pedido-pelo-whatsapp-e-fila-de-espera.md) e nas decisões 116–128: o admin avisa pelo WhatsApp e a tela mostra o aviso.

## Objetivo de negócio

Quando o proprietário decide sobre uma pré-reserva, precisa **saber quem está esperando
pelas mesmas datas**: isso muda a conversa ("tem mais gente interessada") e a decisão.
Também precisa poder tirar alguém da fila (pessoa que ligou desistindo, pedido repetido).

## Fluxo principal

1. No detalhe de uma reserva `SOLICITADA`, a tela mostra **"Na fila: 2 pessoas"** e a lista:
   nome, telefone, e-mail, período, hóspedes e há quanto tempo esperam.
2. Em `/admin/fila`, o admin vê todas as entradas `AGUARDANDO`, por casa, em ordem de chegada.
3. Cada entrada tem **"Abrir no WhatsApp"** e **"Remover da fila"**.
4. Ao confirmar a reserva ([UC-A07](./UC-A07-confirmar-reserva.md)), a tela avisa antes:
   "Há 2 pessoas na fila destas datas. Elas serão avisadas por e-mail que as datas foram confirmadas."
5. Ao recusar ou cancelar ([UC-A08](./UC-A08-recusar-ou-cancelar-reserva.md)), a tela avisa:
   "A primeira pessoa da fila será promovida automaticamente e avisada por e-mail."

## Fluxos alternativos

| # | Situação | Comportamento |
|---|---|---|
| A0 | **V1:** entrada "precisa avisar" (datas confirmadas para outra pessoa) | Aparece primeiro, com a etiqueta "Avisar" e o aviso "Avise <nome> pelo WhatsApp"; o botão **"Já avisei"** (com confirmação) a encerra. Vale o mesmo para o contador de pendentes da tela: *N pessoas precisam ser avisadas* |
| A1 | Admin remove uma entrada | Confirmação nomeando a pessoa e as datas; `CANCELADA`; `FILA_ENCERRADA` enviado (opção de não enviar) |
| A2 | Admin quer avisar à mão (contingência sem e-mail; **na V1 é o caminho normal**) | "Abrir no WhatsApp" com mensagem pré-preenchida |
| A3 | Nenhuma fila | A seção não aparece |

## Fluxos de exceção

| # | Situação | Resposta | O que o admin vê |
|---|---|---|---|
| E1 | Entrada já promovida ou encerrada | `200` (idempotente) | Tela atualizada |
| E2 | Entrada inexistente | `404` | Lista recarregada |
| E3 | Falha de rede | — | Mensagem + Tentar novamente |

## Regras de negócio

| # | Regra |
|---|---|
| RN1 | O admin **não** reordena a fila nesta versão (ordem de chegada) |
| RN2 | Remover é idempotente |
| RN3 | Dados pessoais da fila só aparecem aqui, autenticado |
| RN4 | Nenhuma ação deste UC cria ou altera ocupação de noites |

## Contrato técnico

Ver [API admin](../../03-tecnico/04-api-admin.md): `GET /api/admin/fila?casaId=`
e `DELETE /api/admin/fila/{esperaId}`.

## Critérios de aceite

- [ ] O detalhe da reserva pendente lista a fila das mesmas datas.
- [ ] Confirmar e recusar avisam o que acontecerá com a fila.
- [ ] Remover pede confirmação e é idempotente.
- [ ] Nenhum dado da fila aparece em rota pública.
