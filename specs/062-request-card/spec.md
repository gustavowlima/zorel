# 062 One card for each request

Status: accepted (2026-12-28, owner) and built for the web and the desktop. Builds on 027 (tasks), 055 (hand-offs) and 058 (team lead). One migration: two
optional columns. Tucano 0.9.2 (Apache-2.0) was read for comparison; no code copied.

## The problem

A person asks a team for three things. The lead splits them, and the chat shows a line for each hand-off, then a card for each
report, then the lead's words in between. To know what is done, who has what and what waits for them, the person puts it together
from all of it. The Tasks screen has the answers, but for every chat at once and away from the conversation.

## What it does

1. **One card per request.** When what a person asked becomes two or more parts, one card stands in the chat in place of the
   hand-off lines, where the first of them was. One hand-off alone stays the line it is today.
2. **Its title** is the lead's goal on the board; without one, the start of the person's message.
3. **A line per part,** one line high: the agent's small face, the part's name, who does it, and its state at the end. The state is what the Tasks screen says
   (`stateOf`), in the card's words:

   | Tasks | Card |
   |---|---|
   | `queued` | In line |
   | `working` | Working, and "1 of 3" when it has subtasks |
   | `waiting` | Waiting for a teammate |
   | `needs` | an "Answer" button ("Review" for an approval) in the state's place; it opens a dialog |
   | `yours`, `done` | Ready |
   | `blocked` | Blocked, or Failed when its last reply failed |

   A report of `partial` reads Partial. A dropped part stays, quiet, and leaves the count. The rounds of one review are one line,
   with the last verdict, outside the count.
   **Quiet by design** (owner, 2026-12-28, after a louder draft): three columns that never move (face, name, state), a hairline
   around the card and none between lines, states in plain grey words. No badge on a face, no tag, no coloured state. The only
   colours are the bar's blue and amber on what waits for the person. What an agent does right now is in the drawer, not on the line.
   **Several at once.** A face that moves is an agent at work now (`AgentFace working`, as elsewhere in the app). The face is
   always the part's own agent; whoever else works on it, through its subtasks, is named beside it ("Nina, Bia"). With reduced
   motion the word says it.
   **What waits for the person** (owner, 2026-12-28) never opens in the list nor as a card under it: both moved the conversation
   about. The line keeps its height and shows a small amber button where the state was. It opens a dialog with the question the
   chat has today (`QuestionBody`, `QuestionActions`) or the approval: who asks, for which part, the options, Skip and Send.
   Closing it answers nothing, and the button stays. Each part that waits has its own button.
4. **Subtasks** (one level, `MAX_TASK_DEPTH`) are a count on the line and a list in the drawer.
   **The plan may grow.** Whatever the lead hands out later for the same request joins the card, at the end, and so do new
   subtasks and new "Done when" items. A part made after the turn that first split the work reads "New, in line" until it starts.
   The count and the percentage go back because there is more to do, not because something was lost. A card that
   had ended opens again. Nothing is removed: a part no longer needed reads Dropped. The limits are today's: tasks at once
   (Settings), one level of subtasks, and the chain's budget, after which the chat asks with Continue.
5. **The head says how it stands:** the title (15px, semibold) with the percentage at its end, one 6px blue bar that fills, and under
   it "1 of 4 tasks ready", then new parts, else how many are under way, and the time since the request.
   Every part weighs the same. A ready one is whole; one with subtasks counts those that are ready; else its
   proven "Done when" items; with neither it is 0 until ready. Dropped parts and reviews are out. Rounded down, so 100% shows
   only at the end. It measures what is proven, not the time left, and it goes back when the plan grows.
6. **Reports fold into the card.** A part's report no longer shows as a card of its own: it is in the drawer. The message stays in
   the database, and the lead reads it as today.
7. **When it ends** the card folds to its title, all of it a button that opens the parts again: a check in the faces' column, what
   was asked, and "4 tasks ready in 14 min" under it. The result is the lead's own answer, right under it. Repeating it inside the card would say it twice.
8. **Details in a drawer beside the chat,** not a dialog (only an answer opens one): the person keeps reading and writing. It is the Tasks screen's
   `TaskDrawer`, used here too in place of the chat's thinner `TaskPanel`: state, who, from where, Done when with its proofs, then
   the task's own conversation, where the person can write. New in it, for both screens: a quieter head (who, state, then only
   what there is to say) and the subtasks, which are lines: their work is in the same conversation. In the chat it also has the
   Answer button in the state's place, and the result once ready. On a phone's width it fills the screen.
9. **Out of sight, not lost.** While the card is off the screen, one line of small text over the message box, with no box of its own, says how it stands
   ("Launch posts · 45%", and the Answer button when something waits) and a press on it goes to the card; Answer opens the dialog right there. It takes the place of the lines that say who waits for whom (`Waits`) for these parts,
   which today leave out exactly the tasks that wait for the person.
   **Several requests out of sight** are still one line: "2 requests under way", and the Answer button of the question that has
   waited the longest. A press goes to that request's card, else to the latest. An ended request has no line.
10. **The ordinary requests get the same finish** (owner, 2026-12-28). A question or a permission in a reply, or in Notifications,
   stays where it is, with the same look: a smaller face, the text on one column, an answer of one's own as the last line of the
   options, buttons over a hairline with no band behind them.

The Tasks screen stays as it is, but for its drawer and the fix below.

## No tokens

The card asks no model anything. It reads the tasks, the open approvals and the chats' statuses, which Zorel already keeps and
already sends live. No tool, prompt or rule for agents changes.

## What ties a part to its request

Today nothing does: a goal's parts are those its agent handed out after it (`partsOf`), by time alone. Two requests in one chat
would share a card.

- `turns.request_id`: the person's message that set the turn off. A turn that comes from another (a call back, a follow-up, a
  mention, a task's own chat) takes its request. A message read in the middle of a reply belongs to that reply's request.
- `tasks.request_id`: the request of the turn that made the task. A subtask has it too; its parent is the task whose own chat it
  was made in.
- A part that goes on later (`continues`) stays on its first card, which opens again.
- Both are null for what a routine started and for everything made before: those keep today's lines and cards.
- `GET /api/chats/:id/request-tasks` answers every task of the chat's requests, open and closed, subtasks too (the latest 500).
  Access is the chat's, as for the rest of tasks.

`partsOf` can then use the request instead of the time. That changes when a goal may close, so it is a change of its own, after
this one.

## Fixed on the way

A task whose last reply failed read as "queued" in Tasks: `stateOf` didn't look at a `failed` status. It now reads Blocked there,
since nothing moves it but a person; the card tells the two apart.

## Later

- **An estimate.** From history, never from the model: how long this agent's parts took, as a range ("usually 5 to 10 min"), with
  the time spent waiting for the person left out; past the range, "longer than usual". The times are there (`turns.started_at`
  and `ended_at`, the approvals' dates), but nothing says that two tasks are alike, only that one agent did both. The range may
  be too wide to help. Measure it on real history first, and don't build it if it is.
- The iPhone and Android card. Until then those apps show the lines and the reports, as today.
- A timeline, pictures on the card, and parts named by subject across several agents.

## Checked by

- Server: two requests at once in one chat, each with its parts; a call back, a follow-up, a mention and a subtask keep the request;
  a routine has none; another person's chat answers nothing.
- Rules (pure): each state, the count without dropped parts and reviews, one part against two, a part added later and after the end, old tasks without a request.
- Screen: a question answered in the dialog, and closed without an answer, reports folded, the end, the line over the message box, the drawer, keyboard and screen reader, phone width.
- By hand: a real team with three parts, one of them asking, and Zorel restarted halfway.

## Known limits

- A part done by a mention has no chat of its own: it isn't a part, and its answer stays in this chat.
- Whether the parts have clear names is up to the lead's model, as in Tasks today.
- The card stays where the request was; it doesn't follow the conversation down.
