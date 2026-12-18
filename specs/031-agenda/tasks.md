# Tasks: Agenda (031)

Each phase ends with typecheck, lint and the touched suites green.

## Phase 1 — Server
- [X] T100 Contracts: `AgendaItem`, `Agenda`, `NewMeeting`, `MeetingPatch`; endpoints `GET /api/agenda`, `POST /api/agenda/meetings`, `PATCH /api/agenda/meetings/:id` (access matrix: per-caller).
- [X] T101 Calendar reader: find the caller's signed-in calendar connector, call its list-events tool with their account, map to `AgendaItem`; 5-minute per-person cache; errors reported, not thrown.
- [X] T102 Routine items: expand enabled routines' schedules in the range (reuse `nextRun`).
- [X] T103 Write meetings through the connector's create/update tool.
- [X] T104 Tests: range limits, owner-only, routine expansion, connector error path (fake hub).

## Phase 2 — Desktop
- [X] T110 Sidebar place Agenda after Tarefas; route; i18n.
- [X] T111 Week / Hoje view on the Rotinas calendar component; next-meeting strip with arrows and Entrar.
- [X] T112 Meeting modal, Nova reunião / Editar modal, "Sem conta" modal; Rotinas menu (show routines, account).

## Phase 3 — Phone
- [X] T120 Agenda in the Zorel menu page; day list (A seguir / Mais tarde / Mais cedo); meeting page with back. (apps/mobile/src/app/agenda.tsx, app/agenda/[id].tsx)
