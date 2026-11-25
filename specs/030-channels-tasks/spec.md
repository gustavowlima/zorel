# Feature Specification: Channels, Tasks and Notifications

**Feature Branch**: `030-mobile-pairing` | **Created**: 2026-11-25 | **Status**: In progress

**Input**: the owner's decisions of 2026-11-25 (design discussion and the Doop prototype, canvas `QCZDK_vZug`, page
"Canais e tarefas (027)"). Builds on `027-tasks/design.md` (task model, live states, board), `016-parallel-agents`
(one worktree per writing agent) and `014-server-team` (people, roles, visibility).

## Direction

Zorel is a general assistant that also works on code. Work happens in **channels**; each piece of work is a **task**;
what needs the person lands in **Notificações**. The desktop and the phone show the same model.

## Decisions (owner, 2026-11-25)

| # | Decision |
|---|---|
| D1 | "Conversa" leaves the UI: every conversation is a **channel**, `private` (only its creator) or `shared` (people as members). |
| D2 | Creating a channel asks "Quem participa?" (Só eu / Adicionar membros) only on a team server; on one computer channels are private and the question is not shown. |
| D3 | Members are picked by checking a list of the team (no Tirar / Adicionar buttons); the search only filters. |
| D4 | Every member can write and ask the channel's agents for work; each user message records its author. |
| D5 | An approval goes to the person who started the turn; other members see it read-only. A routine's turn goes to the channel's owners. |
| D6 | Pending decisions stay in the stacked tray above the message box; in a shared channel the tray holds only what waits on **you**; another person's request is a quiet status line ("Aguardando Ana"). |
| D7 | Joining or discarding a worktree in a shared channel: only the channel's owners (creator and anyone with the owner role). |
| D8 | A `done` report no longer closes a task: it moves to **Sua vez** until the person marks it done. |
| D9 | Pendências becomes **Notificações**: "Esperando você" (approvals, questions, Sua vez) on top, then the history (mentions, done, added to a channel, failures, memory to review). One count, "esperando você", on Notificações; Tarefas has no count. |
| D10 | Tarefas: tabs Hoje / Todas / Agendados, Lista and Quadro (kanban) on the desktop, list only on the phone. |
| D11 | Connector suggestions (Agenda, Drive, Notion…) in the first version, from a **visible** system routine "Sugestões das suas contas"; a suggestion is not a task until Iniciar; Ocultar never brings the same item back; only its owner sees it. |
| D12 | Connector accounts are **per person**: a turn uses the accounts of the person who started it; a connected account shows its e-mail. |
| D13 | Code in a channel: side panel tab **Worktrees** (more than one worktree) and **Alterações** per worktree, with a picker. |
| D14 | Phone: no tab bar. Channel header is icons only: [voltar] [Zorel mark → Zorel menu page] [channel options → the channel's places]. Both pages open with a large mark and collapse to a compact bar on scroll. |
| D15 | Push only for Precisa de você and Sua vez, with no content in the notice. |
| D16 | Telegram and other outside channels are out of scope for now. |

## User stories

### US1 — Sua vez (P1)
A teammate agent reports `Status: done`; the task shows **Sua vez** (not closed) until the person reviews it and marks it
done. **Test**: a done report leaves `closed` null and `outcome` "done"; PATCH closed "done" closes it.

### US2 — Notificações (P1)
The person opens Notificações and sees what waits on them (open approvals and questions of the chats they see, tasks in
Sua vez) and the day's history; the sidebar and the phone show one count. **Test**: `GET /api/notifications` returns the
waiting list and the count equals approvals + questions + Sua vez of visible chats.

### US3 — Tarefas screen (P1)
Desktop: Tarefas in the sidebar after Início, Hoje / Todas / Agendados, Lista and Quadro, filters by channel and agent.
Phone: Tarefas as a place in the Zorel menu page, list only.

### US4 — Shared channels (P2, team server)
Create a channel with members, see authors, approvals routed to the requester, read-only for others, members panel.

### US5 — Per-person connector accounts (P2)
Each person connects their own account; a turn uses its requester's accounts; Ajustes › Conectores › Suas contas shows
each account's e-mail.

### US6 — Suggestions (P3)
The system routine proposes suggestions from the person's accounts; Iniciar creates a hand-off task; Ocultar hides it.

### US7 — Worktrees in the channel (P3)
Worktrees tab and Alterações per worktree; join / discard for owners only.

### US8 — Phone navigation (P2)
Zorel menu page, channel header and options page, Notificações and Tarefas on the phone, stacked tray.

### US9 — Push (P3)
Minimal push for Precisa de você and Sua vez.

### US10 — Create a task by hand (P2, owner-approved 2026-11-25)
The person writes a task (title, optional detail), picks the agent and where it comes from (a channel they see, or a
project: a new private channel there), and either starts it now or leaves it planned in Na fila to start later. Same
path as an agent hand-off, with the person as its author. Desktop: dialog, `N` shortcut, "+" on the Na fila column.

## Requirements

- **FR-001** (D8): a `done` report sets `outcome = done` and leaves the task open; only the person (PATCH) closes it.
- **FR-002** (D9): Notificações is composed by the clients from what the server already serves: the open approvals and
  questions of the visible chats (RPC `approvals`), the tasks in Sua vez (`/api/tasks`, open with outcome done), the
  recently closed tasks and the expired approvals (RPC `expiredApprovals`). Count = approvals + questions + Sua vez.
  Mentions and "added to a channel" join the history with phase 4.
- **FR-003** (D10): Tarefas reads `/api/tasks`; the live state is derived on the client from ChatStatus, open approvals and
  `outcome` (Sua vez = open and outcome done).
- **FR-004** (D1, D2): `chats.visibility` (`private` / `shared`) and `chat_people(chat_id, person_id, role owner|member,
  joined_at)`; `seesChat` adds "shared → members"; a shared chat inside a project is seen by its members only.
- **FR-005** (D4): `messages.author_person_id` (null for agents); the composer's turn records `turns.personId` (exists).
- **FR-006** (D5, D6): approvals carry the requester (`turns.personId`); only the requester decides; `decided_by_person`
  stored; the tray API returns only the viewer's decisions plus others' as read-only lines.
- **FR-007** (D7): worktree join / discard require the channel owner role.
- **FR-008** (D11): `suggestions` table (owner, connector, source_key, title, detail, state, routine_id, run_id,
  created_at; unique owner+connector+source_key); system routine visible in Rotinas.
- **FR-009** (D12): connector credentials keyed by person; a turn resolves credentials of its `personId`.
- **FR-010** (D15): `devices.push_token`; push sends only the reason word.
- **FR-011**: all copy in `packages/i18n` (pt-BR and en); no MCP or model names in the UI; desktop follows the Doop
  prototype (memory: prototype is the source of the look).
- **FR-012** (US10): `POST /api/tasks` `{ title 1–200, detail? ≤8000, agentId, chatId? | projectId? (exactly one),
  start }` → 201 Task. Started: the task chat, the person's message (detail or title, plus the answer's Status shape)
  and the turn, `byAgentId` null. Planned: `taskChatId` null, no turn, until `POST /api/tasks/:id/start` (idempotent; only
  someone who sees the task's chat). The agent must be usable in the place (global or that project's); a chat or
  project the person doesn't see answers 404. Capability `work`; both emit the tasks list change.

## Out of scope
Outside channels (Telegram, Slack, WhatsApp), light theme, data migration (development: a fresh database is fine).

## Success criteria
- SC-001: a done report shows the task in Sua vez on desktop and phone within 1 s, and stays until closed by hand.
- SC-002: the Notificações count equals what waits on the person, everywhere it appears.
- SC-003: a member of a shared channel never sees another person's private channel, memory or connector data.
