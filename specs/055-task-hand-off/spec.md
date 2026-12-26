# 055 Hand-offs that keep their context

Status: implemented. Server only: no contract change. Migration: `chats.task_question`. Inspired by Tucano's delegations
(Apache-2.0); no code copied.

## 1. A question goes to the asker first

`zorel_ask_user` on a task another agent gave (`zorel_start_task`, answer awaited) goes to that agent.

- **Nobody holds a turn.** The task's agent ends its turn; the question is a message in the asking chat and the asker's
  next turn there. Its reply is the answer, which starts the task's next turn. No two turns wait on each other. The task
  doesn't report meanwhile.
- **The asker passes it on** with `zorel_pass`. Passing, an empty reply, a failure, Stop, a restart that cut the turn, or the
  asking chat's removal all resume the task's agent, told to ask again: that goes to the person's card.
- **One trip.** The same question again, a second one while one is pending, any after 3 per task, and any after one the asker
  didn't answer go to the person. An asker answering a question can't send its own further up.
- **Straight to the person:** reviews, `reply: false`, tasks the person made, an asker that left or was archived, a turn the
  person's own message started, and tasks from Zorel's meetings agent (its words leave its chat only on a card).
- **Approvals are not questions:** they always go to the person.
- The outside mark (spec 011) goes with the question, the asker's turn, the answer and the turn that goes on.
- What a teammate sends back (question, answer, report) is the newest message when its reader's turn starts: one that came in
  while the reader was still writing was skipped by a live session.

## 2. `continues`

`zorel_start_task({ agent, task, continues })` goes on in an earlier task's own chat. The id comes in the start result; the
chat id in a report's link works too. Same asker, teammate and chat, open or closed; a review, or a task with no chat, is
refused. The task opens again (last outcome cleared) and its answer comes back again. Access card, depth and open-task limits
hold; the duplicate check doesn't apply.

## 3. What surrounds a task

After the task, its first message quotes what was asked in the origin chat (the last person's message before this turn, 1,500
characters) and the hand-offs since then (who, title, state; 8), and says only the task is the job.

- Everyone in the chat can read both, and a task's agent is in the chat. The meetings agent's isn't: it gets none.
- Text from outside is quoted only by a turn that carries its mark. Reviews get no context.

## Known limits

- An asker that replies "I don't know" instead of passing has answered: the teammate must ask again to reach the person.
- The hand-back depends on the asker writing only the answer; anything else in that reply goes along.
