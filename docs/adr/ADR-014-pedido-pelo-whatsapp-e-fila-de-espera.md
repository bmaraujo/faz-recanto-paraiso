# ADR-014 — O clique no WhatsApp reserva as datas, e quem chega depois entra numa fila

| | |
|---|---|
| **Status** | Aceito e **implementado na V1 sem e-mail** (entrega 43 do [progresso](../06-planejamento/03-progresso-de-implementacao.md)); detalhes marcados como **a confirmar** abaixo seguem sem resposta do proprietário |
| **Data** | 2026-12-25 |
| **Origem** | Pedido do proprietário. **Substitui, em parte, o [ADR-010](./ADR-010-pre-reserva-com-expiracao.md)** (que descartou a fila de espera) e **altera a regra R11** de disponibilidade |
| **Decisor** | Proprietário |

## Contexto

Hoje a documentação tem dois caminhos separados:

- o **formulário** ([UC-P04](../02-casos-de-uso/publico/UC-P04-solicitar-reserva.md)) cria uma
  pré-reserva que segura as datas por 48 h;
- o **WhatsApp** ([UC-P07](../02-casos-de-uso/publico/UC-P07-contato-direto.md)) só abre uma conversa. **Não segura nada.**

Na prática, quem fala pelo WhatsApp corre o risco de outra pessoa pedir as mesmas datas
no meio da conversa, e o proprietário só descobre depois. Além disso, para o público toda
data tomada é "ocupado": quem quer uma data que está só aguardando confirmação não sabe
que ela pode voltar a ficar livre, e desiste.

## Decisão

1. **O clique em "Falar no WhatsApp", com datas escolhidas, cria uma pré-reserva.**
   Antes de abrir o WhatsApp, a tela pede **nome, telefone e e-mail** (e o aceite da
   privacidade). É a mesma `SOLICITADA` do UC-P04 (mesma transação, cotação recalculada
   no servidor, mesmo prazo de **48 h**), com `origem = WHATSAPP`. Depois de gravada, o
   WhatsApp abre com a mensagem pré-preenchida contendo o código da reserva.
2. **O WhatsApp continua funcionando em qualquer circunstância.** Sem datas escolhidas, ou
   se a API falhar, o link abre a conversa do mesmo jeito, só que **sem** reservar (a tela
   avisa que as datas não ficaram guardadas).
3. **O calendário público passa a ter três estados:** *livre*, *reservado (aguardando
   confirmação)* e *ocupado*. "Reservado" é só a pré-reserva ainda válida. Reserva
   confirmada, bloqueio e evento externo continuam "ocupado".
4. **Quem quiser datas "reservadas" entra numa fila de espera** ([UC-P09](../02-casos-de-uso/publico/UC-P09-entrar-na-fila-de-espera.md)),
   depois de **ler um aviso** de que não é uma reserva e de que só será atendido se a
   primeira não se efetivar. A fila **não segura datas**.
5. **Quando as datas voltam a ficar livres** (recusa, expiração, cancelamento ou
   desistência), o sistema **promove automaticamente** o primeiro da fila: cria a
   pré-reserva dele (48 h) e o **avisa por e-mail**. Quem estava na fila **sempre é avisado**,
   no momento em que entra, quando chega a vez e quando a fila se encerra.
6. **Quando o proprietário confirma a primeira reserva** ([UC-A07](../02-casos-de-uso/admin/UC-A07-confirmar-reserva.md)),
   as noites passam a "ocupado" na hora, e a fila daquelas datas é encerrada com aviso por e-mail.

## O que isso muda na documentação anterior

| Antes | Agora |
|---|---|
| ADR-010: fila de espera descartada (complexidade alta) | Fila **adotada**, em versão simples: sem reservar datas e sem prioridade manual |
| R11: o público não distingue reserva de bloqueio | O público distingue **só** "reservado (pendente)" de "ocupado". Continua sem tipo, motivo, nome, valor ou prazo |
| UC-P07: o WhatsApp não segura datas | Com datas escolhidas, **segura** (48 h) |
| `noitesOcupadas` inclui pendentes | Pendentes saem para `noitesReservadas` (contrato público muda) |

## Alternativas consideradas

| Opção | Por que não |
|---|---|
| Clique anônimo (sem nome/telefone/e-mail) | Qualquer pessoa ou robô trava as datas só clicando, e não há como avisar a fila |
| Manter só o formulário segurando datas | Não resolve o pedido: o WhatsApp é o caminho principal do público |
| Fila que segura datas | Travaria o calendário por várias pessoas ao mesmo tempo; volta ao problema do ADR-010 |
| Avisar a fila só pelo WhatsApp do admin | Descartada pelo proprietário: o aviso deve ser **automático por e-mail** |
| Notificar todos da fila ao mesmo tempo | Cria corrida entre eles. A promoção em ordem, feita pelo servidor, é justa e não precisa de pressa do hóspede |

## Consequências

**Positivas**
- O proprietário deixa de perder datas por conversa em andamento.
- Quem encontra a data "reservada" tem o que fazer em vez de desistir.
- Toda a lógica de ocupação continua nas mesmas noites e na mesma transação.

**Negativas / a vigiar**
- **O aviso por e-mail depende do domínio e da saída do sandbox do SES** (já pendentes,
  [pendências 1–3](../06-planejamento/02-pendencias-definir.md)). A fila pode ser construída e
  testada antes, **mas não lançada com hóspedes reais**. Enquanto não houver e-mail, a fila
  fica visível ao admin em [UC-A17](../02-casos-de-uso/admin/UC-A17-gerenciar-fila-de-espera.md),
  que pode avisar à mão; isso é só uma contingência.
- **Mais dado pessoal na entrada** (e-mail e telefone antes de abrir o WhatsApp, e dados da
  fila). Ver [LGPD](../05-conformidade/02-lgpd.md).
- Revela ao público que **existe** um pedido pendente numa data (não quem, nem até quando).
- **Pré-reserva automática da fila:** a pessoa recebe 48 h de datas seguradas sem ter
  confirmado "ainda quero". Ela pode desistir pelo link do e-mail
  ([UC-P06](../02-casos-de-uso/publico/UC-P06-cancelar-solicitacao.md)), o que promove o próximo.
- Mais três limites de antiabuso (ver [UC-P09](../02-casos-de-uso/publico/UC-P09-entrar-na-fila-de-espera.md)).

## Pontos assumidos, **a confirmar** com o proprietário

1. **Promoção automática** (em vez de só avisar e deixar a pessoa reservar sozinha).
2. **Fila por casa e por período**: só vale para datas cujas noites estão livres ou
   "reservadas". Se alguma noite é "ocupado", não há fila.
3. **Limite de 3 entradas na fila por e-mail**, e de 10 aguardando por casa.
4. A entrada da fila **vence** 12 h antes do check-in (mesmo teto da pré-reserva) e é
   apagada 90 dias depois.
5. *(V1, sem e-mail: a fila **não** é encerrada ao confirmar; fica "para avisar" até o admin avisar pelo WhatsApp e marcar "Já avisei".)* Ao confirmar a primeira reserva, a fila é **encerrada com e-mail** (não fica esperando uma
   possível desistência futura).

## Quando revisar

- Se a fila quase nunca for usada: simplificar (só o aviso de "reservado") e remover a promoção.
- Se pessoas na fila reclamarem de ter datas seguradas sem ter pedido: trocar a promoção
  automática por "aviso + 24 h de prioridade".
- Se o proprietário preferir decidir quem passa na frente: adicionar escolha manual no UC-A17.
