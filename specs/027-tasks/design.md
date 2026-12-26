# 027 — Tasks in progress (global screen + per chat)

Prototype: Doop canvas QCZDK_vZug, page "Canais e tarefas (027)" (https://design.beyondthebytes.com.br/c/QCZDK_vZug?page=3eYoMLTldV).

## Goal

The person sees, in one place, every piece of work the agents have open: who does it, where (chat, project), what
state it is in and what needs them. Today this lives only in the lead's Markdown tables ("Item | Quem | Status") inside
the messages, which scroll away, go stale and can't be clicked. Two views of the same data:

- **Global**: a `Tarefas` screen in the sidebar, every project.
- **Per chat**: a drawer inside the chat, opened from the activity bar (spec 026), only this chat's tasks.

Two layouts of the global view: **Lista** (default) and **Quadro** (columns by state, see "Board view").

Non-goals: due dates, priorities, manual order inside a column, dragging a task between live states, tasks assigned to
people. Not a project-management tool; it is a live picture of what the team is doing.

## Concept: what a task is

A **task** is one piece of work given to one agent, with a start and an end. It is created in two ways:

| Origin | When | Title |
|---|---|---|
| Hand-off | `zorel_start_task` (already a child chat: `parentId`, `taskBy`) | the task's first line, cut at 80 chars |
| Plan | new tool `zorel_task` (create / update / close), used by the lead instead of the status table | given by the agent |
| Suggestion | a connector has something for the person (a meeting to prepare, a file to review, a Notion page to finish), found by the agent | the suggestion's text |

A **suggestion** is not a task. It lives in the Hoje list with `Iniciar` and `Ocultar` until the person starts it; `Iniciar`
creates a hand-off task whose origin is the suggestion (its source link stays on the row). `Ocultar` removes it for good
and it doesn't come back for the same source item. Suggestions never count in the nav badge.

An @mention alone does **not** create a task (too noisy: every reply mentions someone). The lead registers the planned
items with `zorel_task`, so the board replaces its table. The Tech Leader instructions change to: "Track hand-offs with
`zorel_task`; don't print a status table."

What is stored vs. derived (so nothing goes stale):

- **Stored**: `open` / `closed` and the outcome of the last report (`done | partial | blocked`, from the
  "Status: …" line that `chat/task.rs::report` already parses).
- **Derived at read time** (from `ChatStatus` of the task's chat, or of the origin chat for planned tasks, plus pending
  approvals): the **live state** below.

### Live states (one per task, by priority)

| # | State | Rule | pt-BR | en | Color |
|---|---|---|---|---|---|
| 1 | Needs you | an approval or question of the agent waits on the person | Precisa de você | Needs you | `warning` |
| 2 | Blocked | last report `blocked`, still open | Bloqueada | Blocked | `danger` |
| 3 | Your turn | the agent reported `done` and the person hasn't reviewed it yet (see Closing) | Sua vez | Your turn | `accent` |
| 4 | Working | the agent has a running turn in the task's chat | Trabalhando | Working | `accent` (Loader) |
| 5 | Waiting on agent | the agent waits on a teammate (`ChatStatus.waits`) | Aguardando {agent} | Waiting on {agent} | `text_muted` |
| 6 | Queued | open, nothing running, no report or report `partial` | Na fila | Queued | `text_dim` |
| — | Done | closed by the person after review (shown only under "Concluídas") | Concluída | Done | `success` |

Closing: a `done` report moves a hand-off task to **Sua vez**; it stays open until the person marks it done (row menu,
or the "Marcar como concluída" action on the row). This keeps the review step visible instead of closing the task
silently. `partial` and `blocked` keep it open as before. Planned tasks close with `zorel_task close` or the same row
action. "Descartar" closes without outcome (`dropped`, hidden from Concluídas). Since spec 058 a hand-off given for an agent's goal also closes
when that goal does.

A running agent turn with **no** task (plain @mention work) still shows: as an unnamed row "{agent} · sem tarefa
registrada" under Working, so the list never hides live work. It disappears when the turn ends.

## Direction

Zorel is a general assistant that also works on code, with the code features it already has (projects, agents, approvals,
routines). Tasks are its unit of work for both kinds of job: a meeting brief, a document, or a code change. Nothing in
this spec limits tasks to code.

## Suggestions from connectors (first version)

- **Sources**: connectors the person has connected (calendar, Drive, Notion and any connector with a read tool). The
  agent proposes a suggestion when a connector item needs work from the person or an agent: a meeting with no agenda,
  a shared file waiting for review, a Notion page assigned to them.
- **Where**: the Hoje tab, under "Com base na sua atividade". Each row shows the source connector, the suggestion's
  title, and `Iniciar` / `Ocultar`.
- **Limits**: at most five visible, newest first. No push notifications for suggestions.
- **Storage**: one row per suggestion, owned by one person (see "Channels" › Data changes). Unique on (owner, connector,
  source item id), so a sync never proposes the same item twice.
- **Where it runs**: on whichever server the person uses, the desktop or a team server.
- **A visible routine**: the suggestions come from a system routine, "Sugestões das suas contas", listed in Rotinas like
  any other, so the person can pause it, change how often it looks and see what it costs. It polls the connected
  accounts every 5 minutes; a cheap model reads only new items, and the agent writes a suggestion only when one is
  worth it.
- **Privacy**: the suggestion is built from data the person already authorized for that connector and is shown only to
  the person.

## Tabs: Hoje, Todas, Agendados (proposed)

Replaces `Em andamento | Concluídas` on the global screen (the Quadro switch stays, on Todas).

- **Hoje**: open tasks (Sua vez, Precisa de você, Bloqueada, Trabalhando, Aguardando, Na fila) and today's suggestions.
- **Todas**: every open task plus the last 7 days of done ones (the current Concluídas content).
- **Agendados**: routines with their next run (`012-useful-routines`). A scheduled run is not a task until it starts.

## Channels (decided 2026-11-25)

A **channel** is what the app called a conversation (a chat): the word "conversa" goes away in the UI. One object, two
kinds, set when it is created:

- **Private**: only its creator. The only kind on the desktop (one person; a paired phone is the same person).
- **Shared**: has people as members, owner or member. Only on a team server. Creating a channel there asks "Só eu" or
  "Adicionar membros"; with members it is shared.

Rules:

| Topic | Rule |
|---|---|
| Agents | As today: `chat_members` (agents), routing by `@`, team copy (spec 010) |
| Projects | A channel may live in a project (folder, default agents) or outside one. Inside a project, a shared channel is seen by its members only, not by every project member |
| Writing | Every member can ask the channel's agents for work; each user message shows its author |
| Who started a turn | `turns.personId` (exists): their personal memory, browser logins and connector accounts |
| Approvals | Go to the person who started the turn; other members see the card read-only. A routine's turn (no person) goes to the channel owner. `approvals` gains `decided_by_person` |
| Parallel work | Per agent, not per channel (spec 016): a free agent starts at once; asking an agent already at work queues behind it, and the row says "na fila, depois do pedido de {person}" |
| Hand-offs | A task's child chat (`parentId`) inherits the parent channel's kind and members |
| Memory | A memory learned in a channel takes the channel's audience: private → `owner`; shared → the channel's members. Personal memory reaches only its person's turns (spec 014) |
| Visibility | One rule, in `visibility.ts::seesChat`: private → owner; shared → members; recall and search go through it too |

Connector accounts are **per person**: a connector's credentials (OAuth token or key) belong to the person who connected
it, and a turn uses the accounts of the person who started it. Without this, a member's request in a shared channel would
read another person's Notion or Drive. Suggestions use only their owner's accounts.

Data changes:

| Table | Change |
|---|---|
| `chats` | + `visibility` (`private` / `shared`) |
| `chat_people` | new: `chat_id`, `person_id`, `role` (`owner` / `member`), `joined_at` |
| `messages` | + `author_person_id` (null: an agent's reply) |
| `approvals` | + `decided_by_person` |
| connector credentials | + owner person; keychain key includes the person |
| `suggestions` | new: `owner_id`, `connector`, `source_key`, `title`, `detail`, `state` (`open` / `started` / `hidden`), `routine_id`, `run_id`, `created_at`; unique (`owner_id`, `connector`, `source_key`) |
| `devices` | + `push_token` (the phone registers it when it pairs) |

Existing chats: in development nothing migrates; a fresh database starts with private channels only.

Outside channels (Telegram, Slack, WhatsApp) are out of scope for now.

### Worktrees in a channel

When a channel works on code it can have several worktrees at once (the project's folder, the chat's own one, and one per
agent that writes while another writer is in the same folder, spec 016). The side panel follows its rules (pill tabs,
one panel button in the header):

- **Worktrees** tab, shown when the channel has more than one: one row per worktree (who works in it, branch, base and
  how far behind, +N −M, state Trabalhando / Pronto para juntar / Conflito com main) with Ver alterações, Juntar and ⋯
  (Abrir pull request, Abrir no Terminal, Copiar o caminho da pasta, Descartar worktree); "Novo worktree" on top.
- **Alterações** shows one worktree at a time, chosen in a picker at the top ("Todos os worktrees" first), with its delta
  and Juntar beside it.
- In a shared channel, joining or discarding a worktree is only for the channel's owners (the creator and anyone else
  given the owner role in the channel); the other members see the changes and ask an owner.

### Pending decisions in a channel

Approvals and questions stay in the stacked tray above the message box (`ApprovalTray`, "1 de N"), never as cards in the
timeline. In a shared channel the tray holds only what waits on **you**; another person's pending request shows as a
quiet status line under the agent's message ("Aguardando Ana").

### Mobile channel header and options

The top of a channel on the phone is icons only, like the desktop top bar: [back] [Zorel mark] [channel options]. The
Zorel mark opens the Zorel menu page (the main sidebar's places); the options icon (the side-panel icon, with an amber
dot when something in the channel waits on you) opens the channel's own page: the channel's mark, name and kind, then
"Neste canal" with Tarefas, Navegador, Membros, Alterações, Worktrees, Arquivos and Terminal, each with its state.
Connector accounts are not channel items and live in Ajustes.

Both pages (the Zorel menu and a channel's options) open with a large mark and name; scrolling up collapses them into a
compact bar pinned under the status bar: back, a small mark and the name (plus the connection dot on the Zorel page), on
a translucent ground the list scrolls under. Scrolling back to the top restores the large header.

## Mobile

- The Zorel mark opens a full-screen page (not a dropdown): the mark large, "Zorel" and the connection, then a list
  "Agora" (Notificações with the count, Tarefas, Canais, Novo canal) and a list "Lugares" (Início, Agentes, Rotinas,
  Navegador, Memória, Ajustes). There is no tab bar. Tarefas is a list only (no board) with the same states, rows and
  copy as the desktop list.
- Row actions: `Revisar` / `Concluir` under a Sua vez row, `Iniciar` on a suggestion. Tap opens the task's channel.
- Push: only for **Precisa de você** and **Sua vez**, with no content in the notice.

## Notificações (replaces Pendências, 2026-11-25)

Pendências becomes **Notificações**, the inbox of what concerns the person, so the same decision is not counted in two
places (it was both a Pendência and a Tarefa "Precisa de você").

- Top section **Esperando você**: approvals, questions and Sua vez, decided right there or opened where they were asked.
- Below, the history by day: mentions, a task done, being added to a channel, a failure, memory to review; unread dot,
  "Marcar tudo como lido", tabs Tudo / Não lidas / Menções.
- **One count**: "esperando você" (approvals + questions + Sua vez), on Notificações in the sidebar and on the Zorel
  mark on the phone. Tarefas carries no count of its own.
- Acting stays in the channel (the stacked tray) and on the task row; a notification leads there.

## Global screen: `Tarefas`

Entry: sidebar nav, after `Início` (icon `IconName::CircleCheck`, already in use; no AI icon). No badge on the nav
item: the count of what waits on the person lives on Notificações. Command palette: "Abrir tarefas". Home's "Trabalhando agora"
section stays, with a `Ver todas` link to this screen.

Route: `Route::Tasks { project_id: Option<String> }` (the project's home links here pre-filtered).

### Layout (main pane, same column width as Home)

```
Tarefas                                   [Em andamento | Concluídas]
[Projeto: Todos ▾] [Agente: Todos ▾]                          12 abertas

PRECISA DE VOCÊ  2
┌──────────────────────────────────────────────────────────────────┐
│ (F) Cartão de acesso no desktop                  ● Precisa de você │
│     Frontend · Zorel › Chat "seletor de modelo" · pediu acesso total │
├──────────────────────────────────────────────────────────────────┤
│ (B) Textos de acesso em pt-BR e en               ● Bloqueada       │
│     Backend · …  · "precisa do patch juntado"                       │
└──────────────────────────────────────────────────────────────────┘
TRABALHANDO AGORA  3
  …rows… (verb from spec 026: "executando um comando · 5min 16s") [■]
AGUARDANDO OUTRO AGENTE  1
NA FILA  4
```

- Header: title (`TypeStep` title), `Segmented` (Em andamento / Concluídas), right of the filters the count.
- Filters: two `Select`s (Projeto, Agente). Remembered per session, not saved.
- Groups in the priority order of the states table; a group with no rows is not drawn. Group title is the
  `layout::lead_section` title with `layout::count_pill` (same as Home).
- Rows inside `layout::rows(p)` cards (opaque `bg_surface`, `RADIUS_CARD`), each `ROW_H` (60), separated like Home.

### Row (`ui/task_row.rs`, shared by both views)

| Part | Content | Token / component |
|---|---|---|
| Face | assignee `AgentFace` `FACE_S`, its tone | `face.rs` |
| Line 1 | task title, 1 line, ellipsis | `text`, `TypeStep::Body` |
| Line 2 | `{agent} · {project} › {chat}` (global) or `{agent} · pedida por {by}` (chat) · detail | `text_muted`, `TypeStep::Small` |
| Detail | Working: verb + elapsed (spec 026 verbs table). Needs you: what it asks. Blocked: first sentence of the report's Result. Waiting: "aguarda {agent}". Queued: "aberta há {time}" | — |
| State | dot + label, right aligned | color from the states table |
| Hover actions | `Abrir` (ghost), `Parar` (icon `Square`, only Working), menu `⋯`: Marcar como concluída, Descartar | `Button` `Size::Sm`, `Variant::Ghost` |

Click anywhere on the row = **Abrir**: hand-off task → its task chat beside the origin chat (the existing task drawer);
planned task → the origin chat, scrolled to the message that created it. Needs-you rows open straight on the approval
card.

### Concluídas tab

Last 7 days, newest first, grouped by day ("Hoje", "Ontem", "seg., 17 de nov."). Row state shows the outcome
(`Concluída` `success`, or `Parcial` `warning` for one closed by hand after `partial`). "Carregar mais" at the end.

## Board view (`Quadro`)

### Switch

- Header of the global screen: `Segmented` with two icon+label options, `Lista` (`IconName::List`) and `Quadro`
  (`IconName::LayoutGrid`), left of the `Em andamento | Concluídas` tabs.
- In **Quadro** the `Em andamento | Concluídas` tabs are hidden: Concluídas is a column of the board.
- Remembered across sessions in `Prefs.tasks_board: bool` (same pattern as `routines_list` and `memory_map`).
- Filters (Projeto, Agente) and the count stay and apply to the board too.
- **Chat drawer: list only.** At 380 px a board would show one column at a time and hide the point of it. The drawer's
  footer link becomes "Ver no quadro" when `tasks_board` is on, and opens the global screen filtered to this chat's
  project (`Route::Tasks { project_id }`).

### Layout

```
Tarefas      [≡ Lista | ▦ Quadro]                                    [Projeto ▾] [Agente ▾]  12 abertas
┌ PRECISA DE VOCÊ 1 ┐┌ BLOQUEADAS 1 ┐┌ TRABALHANDO 3 ┐┌ AGUARDANDO 1 ┐┌ NA FILA 3 ┐│N││ CONCLUÍDAS 3 ┐
│ ┌──────────────┐ ││ ┌──────────┐ ││ ┌───────────┐ ││ …            ││ …         ││A││ (7 dias)     │
│ │(F) Cartão de │ ││ │(B) …     │ ││ │(B) Cópia  │ ││              ││           ││ ││              │
│ │acesso no     │ ││ └──────────┘ ││ │vazia some…│ ││              ││           ││0││              │
│ │desktop       │ ││              ││ │executando…│ ││              ││           ││ ││              │
│ └──────────────┘ ││              ││ └───────────┘ ││              ││           ││ ││              │
└──────────────────┘└──────────────┘└───────────────┘└──────────────┘└───────────┘└─┘└──────────────┘
                                                         collapsed empty column ──┘
```

- The board leaves the 760 px Home column and uses the full main pane width, with the same 24 px side padding.
- Columns, in the states table order: Precisa de você, Bloqueadas, Trabalhando, Aguardando agente, Na fila, then
  Concluídas (last 7 days, newest first, at most 20 cards plus "Ver todas" which switches to Lista › Concluídas).
- Column: width 280 px, gap 12 px (`space::X3`), no fill of its own (`bg_canvas`); header = state dot + title
  (`TypeStep::Small`, weight 600, `text_muted`) + `layout::count_pill`. Cards stack with 8 px gap; the column scrolls
  vertically on its own, the board scrolls horizontally when the columns don't fit.
- **Empty column collapses** to a 44 px strip: dot, `0` and the title written vertically (rotate is a transform). It
  stays a drop target only if it is Concluídas. Clicking a strip does nothing; it opens again as soon as a card arrives.
  Exception: when every open column is empty, show the empty state of the list instead of six strips.
- Open count in the header counts the five open columns; Concluídas has its own pill.

### Card (`ui/task_card.rs`)

The only new component. It renders the same parts as the row, laid out vertically; the parts come from one shared
function (`task_row::parts(task, scope) -> TaskParts`) so the list row and the card never disagree.

| Part | Card |
|---|---|
| Face | `AgentFace` `FACE_S` + assignee name, top-left |
| Title | up to 2 lines, ellipsis (`TypeStep::Body`) |
| Meta | `pedida por {by}` · `{project} › {chat}`, 1 line, `text_muted` `TypeStep::Small` |
| Detail | the same detail as the row (verb + elapsed, what it asks, report sentence, …), 1 line |
| State | no state label (the column says it); Working keeps the `Loader` before the detail |
| Hover/focus actions | top-right: `Parar` (`Square`, only Working), `⋯` (Abrir, Marcar como concluída, Descartar / Reabrir). Needs you: `Ver pedido` (primary, `Size::Sm`) at the card's bottom |

Card surface: `bg_surface`, 1 px `border`, `RADIUS_CARD`, padding 12 px. Hover: `bg_control_hover` overlay. Focus: the
same focus ring as rows. Click = Abrir, same rules as the row. "Sem tarefa registrada" cards show in Trabalhando with
the agent name as title and are not draggable (nothing to close).

### Dragging: only to close or reopen

The live columns are computed from what the agents do, so moving a card between them would be undone at the next
status event. Dragging is therefore limited to:

| From | To | Effect |
|---|---|---|
| any open column | Concluídas | `PATCH /tasks/:id {closed:"done"}`. The agent's turn is **not** stopped. |
| Concluídas | anywhere on the open columns | reopen (`closed:null`); the card lands in the column its live state gives, not where it was dropped |
| open column | another open column | not allowed |

Drag uses the lift from `ui/reorder.rs` (card raised, `scale 1.02`, shadow; nothing follows the pointer as a copy of a
different shape). While a drag is on:
- The allowed target is marked: Concluídas gets a 1.5 px dashed `success` outline and the hint "Soltar para concluir";
  when dragging from Concluídas, the open area gets the outline and "Soltar para reabrir".
- The other columns dim to 50 % opacity and their header shows "Muda sozinha".
- **Drop on a column that doesn't accept**: nothing changes; the card springs back to its place (transform, 260 ms
  spring) and a one-line hint shows under the board header for 4 s: "As colunas mudam sozinhas conforme o agente
  trabalha. Arraste para Concluídas para fechar." Dropping outside the board does the same, without the hint.
- After a valid drop: an Undo toast for 5 s ("Tarefa concluída · Desfazer" / "Tarefa reaberta · Desfazer"), same
  pattern as the routine pause toast. Extract that toast to `ui/undo_toast.rs` now (second use).
- Closing a Working or Needs-you task: allowed, no dialog. A pending approval stays in the inbox; the card leaves the
  board. Undo is the safety net.

Dragging is never the only way (WCAG 2.5.7): the `⋯` menu has "Marcar como concluída" / "Reabrir", and the keyboard
move below.

### Automatic moves

When a live state changes, the card moves to its new column with a FLIP transform (from its old screen position to the
new one, 260 ms spring); cards below the gap slide up, cards in the target column slide down to make room. Count pills
change with the same cross-fade as the detail text. A card that moves while the person is dragging another one waits
until the drop. Reduced motion: cards jump, no slide.

### Keyboard

- `Tab` enters the board on the first card of the first non-empty column.
- `←/→` moves focus to the nearest card in the previous/next non-empty column (same row index or the last one);
  `↑/↓` within a column. `Enter` opens, `.` opens the `⋯` menu.
- **Move by keyboard**: `Espaço` picks the card up (announced), `→`/`←` jumps straight to the allowed target
  (Concluídas, or back to the open columns), `Espaço` drops, `Esc` cancels. Same effect and Undo as dragging.
- `Cmd/Ctrl+Z` while the Undo toast is visible undoes.

### Screen reader

- Board: a region "Quadro de tarefas". Each column is a list labelled "{coluna}, {n} tarefas"; each card a button with
  the same label as the row ("{title}, {agent}, {state}, {detail}").
- Collapsed column: list labelled "{coluna}, nenhuma tarefa".
- Polite live region, one message per change, only for:
  - automatic moves into Precisa de você or Bloqueadas: "{title} passou para {coluna}";
  - closing or reopening by the person: "{title} concluída" / "{title} reaberta. Desfazer disponível.";
  - keyboard pick-up and drop: "{title} selecionada. Use as setas para escolher Concluídas e Espaço para soltar." /
    "Movimento cancelado.";
  - refused drop: "Essa coluna muda sozinha."
- Moves into Trabalhando, Aguardando or Na fila are not announced (too frequent), as in the list.

### Narrow window

- Below 960 px the columns keep 280 px and the board scrolls horizontally with scroll snap to each column's start;
  a fade at the right edge says there is more (opacity only).
- Below 720 px the `Quadro` option stays selected but the board renders one column at a time: a `Segmented` row of
  the six column names with their counts above, swipe/arrows switch column, cards full width. Dragging is off there;
  closing is through `⋯` or the keyboard move. `tasks_board` is not changed, so widening the window brings the board
  back.

### Board states

| State | Board |
|---|---|
| Loading | six column headers with `skeleton` count pills, 2 skeleton cards in the first three |
| Empty (no open task) | the list's empty state, centered, Concluídas column hidden |
| Error | the list's error state |
| Offline | columns kept, dimmed 60 %, the same top note; dragging off |
| Filter with no result | the list's "Nenhuma tarefa com esses filtros." |

## Per chat: tasks drawer

Entry points:
1. **Activity bar (spec 026)**: a trailing chip `3 tarefas` (`bg_control`, `RADIUS_CONTROL_SM`) at the bar's right end,
   whenever the chat has open tasks. When no agent is working but tasks are open, the bar shows only the chip
   (left-aligned text "2 tarefas abertas · 1 precisa de você"), instead of hiding.
2. Chat menu (`chat_actions`): "Tarefas desta conversa".

The drawer uses `ui/drawer.rs` like `crew.rs`: right side, card height. Header: "Tarefas" + count, close button.
Body: the same groups and rows as the global screen, filtered to this chat (and its child task chats), line 2 without
the chat name. Footer: "Concluídas (5)" collapsed (`collapse.rs`); "Ver todas as tarefas" link to the global screen.

A task row in the drawer that is a hand-off opens the existing task panel (`chat/task.rs`) in place of the list, with
"‹ Tarefas" back (back on every step).

## States of the screens

| State | Global | Drawer |
|---|---|---|
| Loading | `skeleton::rows` 3 rows under one group title | 2 skeleton rows |
| Empty (Em andamento) | centered: "Nada em andamento" / "Quando um agente receber uma tarefa, ela aparece aqui." | "Nenhuma tarefa aberta nesta conversa." |
| Empty (Concluídas) | "Nenhuma tarefa concluída nos últimos 7 dias." | — |
| Error | "Não foi possível carregar as tarefas." + `Tentar de novo` | same |
| Server offline | rows kept, dimmed 60%, top note "Sem conexão. Mostrando o último estado." | same |
| Filter with no result | "Nenhuma tarefa com esses filtros." + `Limpar filtros` | — |

## Motion (`motion.rs`, transform/opacity only)

- New row: opacity 0→1 and translate-y 8→0, 220 ms ease-out.
- Row changing group (e.g. Working → Needs you): it moves with a 260 ms spring to its new place; the others slide.
- Done: the dot turns `success` with a check, the row stays 1.5 s, then collapses (height to 0 via scale-y + opacity,
  180 ms) and the Concluídas count bumps.
- Detail text change: same cross-fade as spec 026 (out 120 ms up, in 220 ms from below, only after 1.2 s on screen).
- Reduced motion: all changes are instant.

## Accessibility (WCAG AA)

- Each group is a list with its title as label; each row a button: "{title}, {agent}, {state}, {detail}".
- State is never color only: dot + text label.
- Live region (polite) announces only state changes into **Needs you** or **Blocked**, not verbs or elapsed time.
- Keyboard: ↑/↓ move between rows, Enter opens, `.` opens the row menu, Esc closes the drawer. Focus ring as other rows.
- Contrast: `text_muted` on `bg_surface` already passes AA for 13 px; the state labels use the color tokens at text weight
  500, also AA on `bg_surface`.

## Narrow window

Below 720 px: filters collapse into one `Filtros` button (sheet), hover actions move into the `⋯` menu, line 2 drops the
project. The drawer becomes full width over the chat.

## Copy (pt-BR / en)

| Key | pt-BR | en |
|---|---|---|
| `tasks.title` | Tarefas | Tasks |
| `tasks.tab.open` / `.closed` | Em andamento / Concluídas | In progress / Done |
| `tasks.group.needsYou` | Precisa de você | Needs you |
| `tasks.group.blocked` | Bloqueadas | Blocked |
| `tasks.group.working` | Trabalhando agora | Working now |
| `tasks.group.waiting` | Aguardando outro agente | Waiting on a teammate |
| `tasks.group.queued` | Na fila | Queued |
| `tasks.count` | {n} abertas | {n} open |
| `tasks.chip` | {n} tarefas | {n} tasks |
| `tasks.chipIdle` | {n} tarefas abertas | {n} open tasks |
| `tasks.noTask` | sem tarefa registrada | no task recorded |
| `tasks.by` | pedida por {agent} | asked by {agent} |
| `tasks.openFor` | aberta há {time} | open for {time} |
| `tasks.markDone` / `.drop` | Marcar como concluída / Descartar | Mark as done / Drop |
| `tasks.empty.*`, `tasks.error`, `tasks.offline` | as in the states table | — |
| `tasks.view.list` / `.board` | Lista / Quadro | List / Board |
| `tasks.col.waiting` | Aguardando agente | Waiting on agent |
| `tasks.col.done` | Concluídas · 7 dias | Done · 7 days |
| `tasks.col.empty` | {column}, nenhuma tarefa | {column}, no tasks |
| `tasks.drop.close` / `.reopen` | Soltar para concluir / Soltar para reabrir | Drop to close / Drop to reopen |
| `tasks.drop.auto` | Muda sozinha | Moves by itself |
| `tasks.drop.refused` | As colunas mudam sozinhas conforme o agente trabalha. Arraste para Concluídas para fechar. | Columns follow what the agent is doing. Drag to Done to close. |
| `tasks.toast.closed` / `.reopened` | Tarefa concluída / Tarefa reaberta | Task closed / Task reopened |
| `tasks.toast.undo` | Desfazer | Undo |
| `tasks.reopen` | Reabrir | Reopen |
| `tasks.drawer.board` | Ver no quadro | Open the board |
| `tasks.a11y.*` | the screen reader messages above | — |

Reuse `status.*`, the spec 026 verbs and the existing date/elapsed formatters.

## Architecture (how it works)

### Server (`apps/server`)

- Table `tasks`: `id`, `chat_id` (origin chat, cascade), `task_chat_id` (hand-off chat, nullable), `agent_id`
  (assignee), `by_agent_id` (nullable: the person), `title`, `closed` (`null | done | partial | dropped`),
  `outcome` (`null | done | partial | blocked`, last report), `message_id` (the message that created a planned task),
  `created_at`, `updated_at`, `closed_at`. Project comes from the chat (no copy).
- Created in `zorel_start_task` (one row per hand-off) and by the tool `zorel_task` (`create | update | close`,
  `title`, `agent`, `task` id). Report parsing: when a task chat's answer goes back with a "Status:" line, set
  `outcome`; `done` also sets `closed = done`.
- Live state is **not stored**: the server returns open tasks; clients derive the state with `ChatStatus` and
  approvals they already receive.
- API: `GET /tasks?open=1&project=&chat=` and `GET /tasks?open=0&since=` (Concluídas, paginated); `PATCH /tasks/:id`
  (close / drop / reopen from the row menu and the board: `{closed: "done" | "dropped" | null}`). Events on the global status stream: `task.upsert`, `task.removed`, so the sidebar
  badge and both views update live without polling.

### Contracts (`packages/contracts`)

`Task` schema (the stored fields) and the two events. A pure `taskState(task, statuses, approvals)` in
`chat-state.ts`'s style so web and phone derive the same way.

### Desktop

- `crates/zorel-model/src/tasks.rs` (pure, tested): `TaskState`, `live_state()`, `group()` in the table's priority,
  the "no task recorded" rows from running turns, filters. Dictionary from state → (key, color), no chained ifs.
- `ui/task_row.rs`: the shared row and `parts()`; `ui/task_card.rs`: the board card from the same `parts()`.
- `ui/undo_toast.rs`: extracted from `screens/routines/mod.rs` (second use).
- `screens/tasks.rs`: global screen + `Route::Tasks`, nav item and badge in `sidebar.rs`; `screens/tasks/board.rs`:
  columns, collapse, drag (lift and FLIP from `ui/reorder.rs`), keyboard move. `Prefs.tasks_board`.
- `zorel-model::tasks` also has `drop_effect(from, to) -> Close | Reopen | Refuse` (dictionary, tested) so the rule
  lives outside the view.
- `screens/chat/tasks.rs`: drawer, opened from the activity bar chip (spec 026 `ActivityBar`) and the chat menu.
- Store: `tasks` map fed by the snapshot + events, like `statuses`.

### Phases

1. Server table, `zorel_start_task` creating rows, report → outcome, API + events. Contracts. (backend)
2. `zorel-model::tasks` + global screen (Lista) + nav badge. (frontend)
2b. Quadro: card, columns, drag/keyboard move, undo toast. (frontend)
3. Chat drawer + activity bar chip (after spec 026 ships). (frontend)
4. `zorel_task` tool + Tech Leader instructions (stop the status table). (backend + tech leader)
5. `Sua vez` state and the "Marcar como concluída" action for done reports. (backend + frontend)
6. Suggestions: connector sources, storage with unique (connector, item), Hoje list with Iniciar / Ocultar. (backend + frontend)
7. Tabs Hoje / Todas / Agendados on the global screen. (frontend)
8. Channel link on tasks, once the Projects-vs-channel decision is made. (backend + frontend)
9. Mobile Tarefas tab: list, swipe actions, badge, push for Precisa de você and Sua vez. (mobile)

## Acceptance criteria

1. A `zorel_start_task` creates a task that appears in both views within 1 s, under Working while the agent runs.
2. An approval asked by the task's agent moves the row to **Precisa de você**; deciding it moves the row back.
3. A report "Status: done" closes the task; it plays the done motion and appears under Concluídas.
4. "Status: blocked" keeps it open under **Bloqueadas** with the first sentence of Result as detail.
5. An agent working with no task shows as "sem tarefa registrada" under Working and disappears when its turn ends.
6. Tarefas has no badge; the one count (approvals + questions + Sua vez) sits on Notificações and on the phone's Zorel mark.
7. Filters by project and agent combine; the project home opens the screen pre-filtered.
8. Clicking a hand-off row opens its task panel; a planned row scrolls the origin chat to its message.
9. The activity bar shows the chip with the open count, also when nobody is working.
10. Every state (loading, empty, error, offline, no filter result) renders as specified.
11. Reduced motion: no animation. Keyboard alone can reach, open and close every row.
12. All copy comes from `packages/i18n` in pt-BR and en; the row never shows an English step title.
13. The Lista/Quadro choice survives a restart; the chat drawer is always a list.
14. The board shows the six columns in order with counts; an empty column is a 44 px strip; all open columns empty
    shows the empty state.
15. Dragging an open card to Concluídas closes it with an Undo toast; dragging from Concluídas reopens it into the
    column of its live state; any other drop springs the card back and shows the "mudam sozinhas" hint.
16. A live state change moves the card to its new column with the FLIP slide (instant with reduced motion).
17. Keyboard alone can move focus across columns and close/reopen a card (Espaço, setas, Espaço); the screen reader
    hears the messages listed under "Screen reader" and nothing for moves into Trabalhando, Aguardando or Na fila.
18. Below 720 px the board shows one column at a time with the column switcher; dragging is off there.
19. A `done` report puts the task under **Sua vez** with its badge; it stays there until the person marks it done.
20. A suggestion appears in Hoje after its connector's next sync; `Iniciar` creates a hand-off task whose origin is the
    suggestion; `Ocultar` never brings back that source item.
21. Suggestions never count toward the Notificações count.
22. On mobile, Tarefas is a bottom tab with the same states and copy as the desktop list; there is no board.
