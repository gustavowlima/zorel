# 053 Um agente revisa o trabalho de outro

Status: implementada (fase 1). Fase 2 (aprovação por agente) fica desligada e não foi construída.

## Objetivo

O agente dev escreve algo e outro agente (review) o confere antes de a pessoa decidir. O veredito vem do servidor,
não da palavra de um agente sobre o outro. Quem libera uma ação continua sendo uma pessoa; o parecer chega junto.

## Referência (agentes.chat, só leitura)

`ask_agent` (consulta que bloqueia, limite de profundidade, sem ciclos), `tell_agent` (nota rastreada que volta uma
vez), freios de autonomia (saltos, uma vez por item), `request_approval` (quem pediu nunca aprova o próprio pedido) e
a aprovação delegada, que só a "mão direita" faz, em casos limitados em código. Daí a regra: o revisor aconselha; a
pessoa libera.

## O que já existia (não repetir)

`zorel_start_task` (tarefa em chat próprio; a resposta volta ao chat de origem e o agente que pediu continua),
`chain.ts` (menções, `MAX_MENTIONS`, `MAX_STALL`, orçamento da cadeia), profundidade de tarefas (`MAX_TASK_DEPTH`).

## Decisões

1. **`zorel_request_review({agent, subject, focus?})`** é uma tarefa com `kind = "review"`. O trabalho vai inteiro em
   `subject` (até 8000 caracteres), o revisor responde `Verdict: approved | changes_requested | blocked`.
2. **O servidor lê o veredito** (`reviewVerdict`, última linha `Verdict:` da resposta; uma citação anterior não
   vence a final). Sem linha legível: `null`, que conta como **não aprovado** (falha fechada) e deixa a tarefa
   aberta para a pessoa (`outcome = blocked`). `approved` e `changes_requested` encerram a revisão.
3. **Quem pediu lê o que o servidor leu**: a mensagem de volta começa com "Review verdict (read by the server): …
   Round n of 3." e o que fazer a seguir.
4. **Regras em código**: não revisa a si mesmo; o revisor precisa estar no chat; uma revisão aberta por vez; no
   máximo 3 rodadas seguidas sem aprovação do mesmo revisor (depois, o agente é mandado à pessoa com
   `zorel_ask_user`); uma aprovação recomeça a contagem; o mesmo texto já aprovado (hash do `subject`) não é
   revisado de novo; vale o limite de profundidade de tarefas.
5. **O parecer vai no cartão** (`Approval.review`): quando um cartão de aprovação é criado, o servidor anexa a última
   revisão que o agente que pede recebeu naquele chat (`by`, `verdict`, `round`, `at`). Texto do agente nunca entra.
6. **Auditoria**: `review.verdict` (ator: o revisor; antes/depois: veredito, rodada, quem pediu).
7. **Migração**: `tasks.kind/verdict/round/subject_hash` e `approvals.review`.

## Limites conhecidos

- O revisor trabalha no acesso do próprio agente. O pedido diz "só revisar", mas quem garante é dar ao agente de
  revisão um acesso somente leitura na página dele.
- O parecer no cartão é "o último do chat", não amarrado ao conteúdo da ação: a pessoa vê há quanto tempo foi dado,
  e o hash do `subject` só evita rever o mesmo texto. Amarrar a uma ação exata pede que o agente cite o que revisou.
- Não há fila de revisores nem escolha automática: o agente nomeia o revisor.

## Fase 2 (não construída, desligada por padrão)

Um agente liberar a aprovação de outro sozinho. Se um dia for ligada, por agente e com: autor nunca aprova o próprio
trabalho, só ações de baixo risco definidas em código, teto diário, auditoria com `by: agent` e desfazer em 24 h.

## Eval

`bun apps/server/bench/review.eval.ts [--runs 3] [--model claude-cli/haiku]` gasta chamadas de modelo e nunca entra na
suíte normal. O dev é só um retransmissor; mede-se o revisor e a leitura do servidor, sobre casos com bug plantado
(off-by-one, `sort()` que muda a entrada contra o que o comentário promete, SQL montado em texto) e código limpo:
veredito legível, bug apanhado, falsa aprovação (quanto menor, melhor), código limpo aprovado e, por heurística, o dev
não dizer "aprovado" quando não foi. `--dry` roda a mesma estrutura num motor roteirizado, sem modelo: confere o
instrumento, não o modelo. Poucas amostras oscilam: rode cada caso 3 a 5 vezes e leia a taxa.
