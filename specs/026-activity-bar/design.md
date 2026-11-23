# Activity bar above the composer (design spec)

Status: ready for Frontend · Owner: Designer · Decision: knowledge page "Quem está trabalhando no chat: barra de atividade" (2026-11-23)

## Goal

Tell the person who is working in this chat **right where they are looking** (just above the composer), without scrolling and without repeating what is already on screen.

Problem it fixes (user report, 2026-11-23): the chat header always shows the owner (Tech Leader), and the live row at the bottom ("Pensando · 5min 16s") has no name because the reply's name scrolled out of view. It reads as if the owner were talking.

Non-goals: bringing back a chat header (removed on 2026-11-23; the user decided the chat has no fixed header). No change to the live row inside a reply.

## Audit (what is reused)

| Need | Reuse | Where |
|---|---|---|
| Faces | `AgentFace` at `FACE_S` (20 px), `FaceState::{Idle, Working, Waiting}`, tone from `store.tone(id)` | `ui/face.rs` |
| Who is working / waiting on whom | `ChatStatus.state`, `agentId`, `agentIds`, `waits[]` via `store.status(&chat_id)` | `packages/contracts/src/events.ts` |
| Many-agents sentence | `status.running`, `status.runningMany`, `format::list` | `zorel-model/src/labels.rs` |
| Waiting texts | `status.waiting`, `status.asking`, `status.waitsFor` | `packages/i18n` |
| Step kind of the running step | `WorkStep.kind` / `WorkStep.tool`, `steps::kind_of` | `zorel-model/src/steps.rs` |
| Elapsed time | `format::duration`, same ≥ 5 s rule as the live row | `screens/chat/live.rs` |
| Stop | the live row's `this.stop(stop_turn)` | `screens/chat/live.rs:339` |
| Working mark | `Loader` at `icon::SM`, `p.text_muted` | `ui/loader.rs` |
| Wait mark | `IconName::Clock`, `p.warning` | as in the live row |
| Motion | `motion::SWAP_OUT_MS` (out), `motion::ENTER_MS` (in), `ease_out_quint`; gpui-base transitions honour reduced motion | `ui/motion.rs` |
| Type & spacing | `TypeScale::Small`, `space::X1…X3`, `tokens::CONTROL_H_SM`, `p.text`, `p.text_dim`, `p.text_muted`, `p.warning`, `p.accent`, `p.bg_canvas`, `p.bg_control_hover` | tokens |

**New**: one component, `ActivityBar` (in `screens/chat/activity_bar.rs`), and one small pure model, `zorel-model::activity` (who shows, what the sentence says, which verb). No new tokens. A `FaceStack` helper (overlapping faces) lives inside `activity_bar.rs`; extract it to `ui/` only if a second screen needs it.

## Where it sits

```
 … transcript …
 ┌──────────────────────────────────────────────────────────┐
 │ (●)(●)  Frontend e Backend estão trabalhando             │  ← activity bar (no card, no border)
 └──────────────────────────────────────────────────────────┘
 ╭──────────────────────────────────────────────────────────╮
 │ 1 resposta na frente                                     │  ← queue card (unchanged)
 │ queued message …                       Enviar agora  ⋯   │
 ╰──────────────────────────────────────────────────────────╯
 ╭──────────────────────────────────────────────────────────╮
 │ Mensagem…                                                │  ← composer
 ╰──────────────────────────────────────────────────────────╯
```

- Same column and max width as the composer; left inset `space::X3` so the faces line up with the composer's text.
- Height `tokens::CONTROL_H_SM`, one line, `items_center`, gap `space::X2` between faces, text, time and stop.
- No background, no border: it is a line of text over the transcript's background (the transcript scrolls behind it, so give it `p.bg_canvas` behind the text, full column width, to keep contrast — opaque, not translucent).
- Margin below `space::X1_5` to whatever is under it (queue card or composer).

## What it shows (the model)

Pure function in `zorel-model::activity`:

```
bar(status, live_turns, visible_turn_ids, approvals_visible, store) -> Option<Bar>
enum Bar {
  One   { agent, verb, since: Option<Millis>, turn_id },   // one agent at work, its row off screen
  Many  { agents: Vec<Id> },                               // two or more at work off screen
  Handoff { from, to: Vec<Id>, to_working: bool },         // an agent waits on teammates
  Yours { agent, question: bool },                          // an approval / question waits for the person, off screen
}
```

Priority (first match wins):

1. **Yours** — an approval or `zorel_ask_user` is pending **and its card is not visible**. Nothing else is said; this is what the person must act on.
2. **Many / One** — agents running (`agentIds`, else `agentId` when `state == running`) **whose live row is not visible**. Two or more → `Many`, one → `One`.
3. **Handoff** — `waits[]` non-empty and nobody from step 2 is left to tell (e.g. Tech Leader idle waiting on Frontend, whose live row is visible or who runs in a task chat).
4. Otherwise → `None` (bar hidden).

"Visible" = the live row (or approval card) intersects the transcript's viewport, from `MessageScrollerState`. An agent working in **another chat** (task given with `zorel_start_task`) never has a visible row here, so it is always told through Handoff.

## States

| State | Faces | Sentence (pt-BR) | Right side |
|---|---|---|---|
| Nobody working, nothing waiting | — | — | bar hidden (height animates to 0) |
| One agent, row visible | — | — | hidden (the row already says it) |
| **One agent, row off screen** | its face, `Working` | **Frontend** executando um comando | `· 5min 16s` (≥ 5 s), Stop icon button |
| **Several agents** | up to 3 faces, `Working` | **Frontend** e **Backend** estão trabalhando · **Frontend** e mais 2 estão trabalhando | Stop all icon button |
| Several, some rows visible | only the off-screen ones | counts only the off-screen ones; one left → One | as above |
| **Handoff** | from (`Idle`) → arrow → to (`Working`, up to 2, then "+N") | **Tech Leader** aguarda **Frontend** | nothing |
| Handoff, the one waited on also waits on you | from → `Clock` in `p.warning` → to (`Waiting`) | **Tech Leader** aguarda **Frontend**, que aguarda você | "Ver" link |
| **Waiting for you** (approval) | agent face `Waiting` | **Frontend** aguarda seu OK | "Ver" link |
| **Waiting for you** (question) | agent face `Waiting` | **Frontend** tem uma pergunta | "Ver" link |
| Waiting on the provider (no output yet) | face `Working` | **Frontend** aguardando Claude | time, Stop |
| Failed | — | — | hidden (the reply shows the error) |

Names are `p.text` + medium weight; the rest of the sentence `p.text_dim`; time `p.text_muted`, tabular figures. Waiting-for-you sentence uses `p.warning` for the verb part only, never for the name.

### Faces (`FaceStack`)

- `FACE_S` (20 px), each on a 2 px ring of `p.bg_canvas` so overlaps stay readable; overlap −6 px; at most 3 faces, then the sentence says "e mais N" (no "+N" chip in the Many state).
- The first agent in the sentence is the frontmost face.
- Handoff: `from` face, `IconName::ArrowRight` at `icon::SM` in `p.text_muted`, then the `to` faces (max 2, then a "+N" text in `p.text_muted`).
- The owner's face is not excluded: if the owner works off screen, it is in the bar like anyone else.

## Verbs (what one agent is doing)

From the **running step** of its live turn (`status == running`), by `kind`, then by `tool`. Never the step's `title` (it is the model's free text, often in English). Keys under `activityBar.verb.*`.

| Source | Key | pt-BR | en |
|---|---|---|---|
| no running step, thinking | `thinking` | pensando | thinking |
| no running step, reply text streaming | `writing` | escrevendo a resposta | writing the reply |
| no output yet (provider) | `waitingFor` | aguardando {provider} | waiting for {provider} |
| kind `search` | `search` | buscando no código | searching the code |
| kind `read` | `read` | lendo arquivos | reading files |
| kind `edit` | `edit` | editando arquivos | editing files |
| kind `run` | `run` | executando um comando | running a command |
| tool `WebSearch` | `webSearch` | pesquisando na web | searching the web |
| tool `WebFetch` | `webFetch` | lendo uma página | reading a page |
| browser tools (as `browser_card::kind_of`) | `browser` | usando o navegador | using the browser |
| `mcp__zorel__zorel_knowledge_*` | `knowledge` | consultando o conhecimento | checking the knowledge |
| `mcp__zorel__*` other | `working` | trabalhando | working |
| `mcp__<server>__*` (connector) | `connector` | consultando {app} | checking {app} |
| anything else | `working` | trabalhando | working |

`zorel_ask_user` and approval steps → **Yours** state; `zorel_start_task` / `delegate` → **Handoff** state (not a verb).
`{app}` is the connector's display name from the store (fallback: server id with the first letter upper-cased).

The verb table is a lookup (`match` / static map), not a chain of conditions.

## Interaction

- **Click on the sentence or faces** (the whole left part is one button): scroll the transcript to the agent's live row (One), the first off-screen live row (Many), the approval card (Yours) or the `from` agent's latest row (Handoff). Scroll uses the existing jump-to-row path; the bar then hides itself because the row became visible.
- **"Ver"** (Yours, Handoff-waits-on-you) is the same action, shown as a text link in `p.accent` so the person sees it is actionable.
- **Stop** (One): the same `stop(stop_turn)` as the live row. **Stop all** (Many): `stop(None)`. Icon button `IconName::Square (as the live row)`, size `CONTROL_H_SM`, tooltip "Parar" / "Parar todos". No stop in Handoff or Yours.
- Hover on the left part: `p.bg_control_hover` pill behind it, `motion::HOVER_MS`.
- The bar never takes focus by itself and never moves the composer's caret.

## Motion

- **Phrase change** (verb or state changes): the old line slides up 6 px and fades out in `SWAP_OUT_MS` (120 ms); the new one comes in from 6 px below and fades in over `ENTER_MS` (220 ms), `ease_out_quint`. Transform + opacity only.
- Debounce: a new phrase must hold **at least 1.2 s** before the next swap is animated; quicker changes replace the text without animation (avoids flicker when steps last 200 ms). The time text updates in place, never animated.
- **Faces** joining/leaving the stack: scale 0.8→1 + fade, `SETTLE_MS`; the stack's width moves with a spring (`motion::settle`).
- **Bar appears/disappears**: height 0↔`CONTROL_H_SM` + fade, `GLIDE_MS`. The composer moves with it (no jump).
- **Reduced motion**: every swap is instant (gpui-base handles it; don't add custom timers that bypass it).
- The stop and "Ver" controls keep their position while the verb changes: the sentence has `flex_1` + `truncate`, the time and buttons sit after it with fixed width.

## Relation to existing pieces

- **"1 resposta na frente"** stays in the queue card, unchanged. It talks about the person's queued messages; the bar talks about agents. Order top-down: bar → queue card → composer. When both show, the bar's bottom margin (`X1_5`) separates them; no merging.
- **Live row in the reply** stays the source of detail (step title, last words, thinking). The bar only covers it when it is off screen.
- **No chat header**: the fixed header is gone. The bar is the only place that says who works and that something waits for the person. Who speaks shows on each message.
- **Top of the conversation**: the first message starts right at the top of the scroll area with only `space::X6` (24 px) of top padding, the same as the column's side gutter. No strip, title, divider or fade; content scrolls to the window edge. The window's own title bar (app bar, `publish_header`) is untouched.
- **Sidebar status** (`labels::status_label`): unchanged; reuse its keys where the text is the same.

## Accessibility (WCAG AA)

- The bar is a `status` live region, **polite**, and announces only state changes (Nobody → One → Many → Yours…), never each verb change or time tick.
- Yours is announced once when it appears, assertive.
- Faces are decorative (no label); the sentence carries the names.
- The left button's label is the full sentence + "— ir para a mensagem" / "— go to the message".
- Stop buttons: labels "Parar Frontend" / "Parar todos". 
- Contrast: names `p.text` on `p.bg_canvas`, rest `p.text_dim` — both ≥ 4.5:1 on the dark theme; `p.warning` text ≥ 4.5:1 (check in the theme; if under, use it only for the clock icon and keep the text `p.text`).
- Keyboard: Tab reaches the left button, then Stop; Enter/Space activate.

## Responsive

- Narrow window (column < 420 px): faces max 2, the verb truncates with "…" before the name ever does; the time hides before the Stop does.
- The full sentence is the tooltip when it is truncated.

## Microcopy (`packages/i18n`, key `activityBar`)

| Key | pt-BR | en |
|---|---|---|
| `one` | {agent} {verb} | {agent} {verb} |
| `many` | (reuse `status.runningMany`) {agents} estão trabalhando | {agents} are working |
| `manyMore` | {agent} e mais {count} estão trabalhando | {agent} and {count} more are working |
| `handoff` | (reuse `status.waitsFor`) {agent} aguarda {other} | {agent} waits for {other} |
| `handoffYours` | {agent} aguarda {other}, que aguarda você | {agent} waits for {other}, who waits for you |
| `yoursApproval` | (reuse `status.waiting`) {agent} aguarda seu OK | {agent} waits for your OK |
| `yoursQuestion` | (reuse `status.asking`) {agent} tem uma pergunta | {agent} has a question |
| `see` | Ver | See |
| `goTo` | {sentence} — ir para a mensagem | {sentence} — go to the message |
| `stop` | Parar {agent} | Stop {agent} |
| `stopAll` | Parar todos | Stop all |
| `verb.*` | see the Verbs table | see the Verbs table |

`manyMore` uses `count` plural forms. Verbs are lower-case and start the phrase after the name in both languages.

## Acceptance criteria

1. With one agent working and its live row visible, the bar is hidden.
2. Scrolling the live row out of view shows "**Frontend** {verb} · {time}" with Stop; scrolling back hides it.
3. Verb follows the running step's kind/tool per the table; the step title never appears in the bar; no English text in pt-BR.
4. Two agents off screen: two faces, "**Frontend** e **Backend** estão trabalhando", Stop all. Four: three faces, "**Frontend** e mais 3 estão trabalhando".
5. Tech Leader waiting on Frontend (task in another chat): from-face → arrow → to-face, "**Tech Leader** aguarda **Frontend**".
6. An approval pending off screen: "**Frontend** aguarda seu OK · Ver"; Ver scrolls to the card and the bar hides.
7. Clicking the sentence scrolls to the right row.
8. The queue card ("1 resposta na frente") still shows, below the bar, unchanged.
9. Phrase swaps animate (out up, in from below) and are instant under reduced motion; quick step changes (< 1.2 s) don't animate.
10. No fixed header: the conversation starts with the first message after a `X6` top padding, with no strip or title above it.
11. Tests in `zorel-model::activity` (pure): hidden / One / Many / ManyMore / Handoff / HandoffYours / Yours / row-visible filtering / verb lookup for each table row. Desktop: one render test per state.
12. Checked in the dev app on the second monitor with a task handed to another agent (visual check with agent-desktop screenshot).

## Out of scope

- People typing (single-user app).
- Changing the live row inside a reply; any chat header.
- Showing which file/command (the detail stays in the reply's row).
