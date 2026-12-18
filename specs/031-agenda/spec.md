# Feature Specification: Agenda

**Feature Branch**: `030-mobile-pairing` | **Created**: 2026-11-25 | **Status**: In progress

**Input**: the owner's decisions of 2026-11-25 and the Doop prototype (canvas `QCZDK_vZug`, page `3eYoMLTldV`:
"Agenda · Semana" `3TpuKJF9kE`, "Agenda · Reunião" `dDdHKcYD5M`, "Agenda · Reunião · Depois" `lkMq7zwCEm`,
"Agenda · Sem conta" `AYxoZJtCY2`, "Mobile · Agenda" `zAasTEVxNH`). Builds on `030-channels-tasks` (per-person
connector accounts D12, suggestions D11) and the routines calendar.

## Direction

The Agenda is the person's own calendar, synced from their calendar account, with Zorel's routines as a lighter layer.
It is the base for a later transcription bot that joins meetings; the meeting detail already has room for the
transcript, summary and tasks taken from it.

## Decisions

| # | Decision |
|---|---|
| A1 | Agenda is its own place in the sidebar, after Tarefas (desktop) and in the Zorel menu page (phone). Rotinas stays the place to create and edit routines. |
| A2 | Events come from the person's **own** calendar account (Google Agenda first; Outlook later), through their connector sign-in (030 D12). No one else sees them. |
| A3 | The week view reuses the Rotinas calendar (grid, blocks, tokens). Meetings: blue blocks; routines: muted blocks with the agent's face, opening the routine. |
| A4 | No side panel: the next meeting is one horizontal strip above the grid with up/down arrows (previous / next meeting) and Entrar. |
| A5 | Add, edit and the meeting detail open in **modals**, as in Rotinas. |
| A6 | "Preparar pauta" is removed (owner, 2026-11-25). |
| A7 | Transcription bot: hidden until it ships (default until the owner decides otherwise). |
| A8 | "Rotinas: visíveis" is a small menu: show routines on/off, the calendar account (default). |
| A9 | Phone: a meeting opens as a full page with a back button (default, follows the phone's pages). |
| A10 | "Virar tarefa" (after a meeting, once transcripts exist) creates the task in a new private channel (default). Out of scope until the bot ships. |

## User stories

### US1 — See my week (P1)
With a calendar account connected, Agenda › Semana shows this week's meetings and routine runs; Hoje shows one day.
**Test**: events in the range come back from `GET /api/agenda?from&to` for the caller only; routines' next runs in the
range are included as `kind: "routine"`.

### US2 — Next meeting (P1)
The strip shows the next meeting from now; the arrows step to the previous/next one; Entrar opens the meeting link.

### US3 — Meeting detail (P1)
Clicking a meeting opens the modal: time, link (Entrar na chamada), people with their answers, Editar.

### US4 — Add / edit a meeting (P2)
Nova reunião and Editar open a modal (title, day, start/end, people, link); saving writes to the person's calendar
through their connector. A failure keeps the modal open with the error.

### US5 — No account (P1)
Without a calendar account: the week shows routines only, under the "Conecte sua agenda" modal (Google Agenda,
Outlook), saying it uses only their account.

### US6 — Phone (P2)
Mobile › Agenda: a day list (A seguir, Mais tarde, Mais cedo) with Entrar; a meeting opens as a page.

## Requirements

- **FR-001**: `GET /api/agenda?from&to` returns `{ account: { connector, email } | null, items: AgendaItem[] }` where
  `AgendaItem = { id, kind: "meeting" | "routine", title, start, end, link?, people?, routineId? }`, for the caller's
  own account only; range at most 31 days.
- **FR-002**: meetings are read through the caller's calendar connector (per-person OAuth, `hub.call(..., personId)`),
  cached per person for 5 minutes; a connector error answers `account` with `error` and routines still listed.
- **FR-003**: `POST /api/agenda/meetings` and `PATCH /api/agenda/meetings/:id` write through the same connector; only
  the caller's own calendar.
- **FR-004**: routine items come from enabled routines the caller sees, expanded from their schedule in the range.
- **FR-005**: the desktop and the phone draw only from these endpoints; strings in `packages/i18n` (en, pt-BR).

## Out of scope

Transcription bot, transcripts, summaries and "Virar tarefa" (A7, A10); Outlook; shared/team calendars.
