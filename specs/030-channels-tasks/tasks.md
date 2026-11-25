# Tasks: Channels, Tasks and Notifications (030)

Phases ship one at a time; each ends with typecheck, lint and the touched suites green.

## Phase 1 — Sua vez and Notificações (server + contracts)
- [X] T001 `db.ts`: a done report keeps the task open (`outcome = done`, `closed` null) (FR-001); db and runtime tests updated.
- [X] T002 Notificações needs no new endpoint: RPC `approvals` / `expiredApprovals` and `/api/tasks` already carry it (FR-002).

## Phase 2 — Desktop
- [X] T010 Sidebar: Tarefas (after Início), Pendências → Notificações (bell, the one count), Conversas → Canais.
- [X] T011 Tarefas screen: Hoje / Todas / Agendados, Lista and Quadro, filters, Sua vez state, Revisar / Marcar como concluída. Quadro drag: dashed outline on the column that takes the card, the others at 50 % with "Muda sozinha", a refused drop springs the card back with a 4 s hint, 20 cards per column then "Ver todas" (the list), empty strips spell their title down the strip (GPUI can't rotate text: a letter a line).
- [X] T012 Notificações screen: Esperando você (decide in place) + history.
- [X] T013 i18n: every new string in pt-BR and en.

## Phase 3 — Phone
- [X] T020 Zorel menu page (Agora / Lugares), collapsing header; Recentes → Canais.
- [X] T021 Channel header icons only; channel options page.
- [X] T022 Tarefas and Notificações places; stacked approval tray in the channel.

## Phase 4 — Shared channels (team server)
- [X] T030 Schema: `chats.visibility`, `chat_people`, `messages.author_person_id`, `approvals.decided_by_person`.
- [X] T031 `visibility.ts`: shared → members; recall and search through it.
- [X] T032 API: create with members, add / remove members, roles; approvals decided only by the requester.
- [X] T033 Desktop: Novo canal dialog (team server question, checked list), members panel, authors, read-only lines. "Sair do canal" (members panel, non-owners; the engine lets a member send the list minus only themself), read-only lines (an approval or question another person decides reads "Aguardando {nome}" above the box). the title row's "Compartilhado · N pessoas" badge (opens Membros). (Left out: the "fora do projeto" hint on a person.)
- [X] T034 Phone: Novo canal sheet (Canais +), authors, tray filter (read-only "Aguardando Ana"); options "Membros" lists people. The global count (menu, Notificações) still counts approvals another person decides.

## Phase 5 — Per-person connector accounts
- [X] T040 OAuth sign-ins keyed by person (`mcp-oauth:<server>@<person>`, local keeps the old key); the hub keeps one client per server and person; turns use their requester's accounts; `/api/mcp/signed-in` answers for the caller with `accounts` (e-mail from the id_token). Key/token connectors stay the team's (Da equipe). Routines still call as the local person: follow-up.
- [X] T041 Ajustes › Conectores › Suas contas with the account e-mail.

## Phase 6 — Suggestions
- [X] T050 `suggestions` table and the system routine "Sugestões das suas contas".
- [X] T051 Iniciar / Ocultar; Hoje list and board strip. (The suggestions card sits under the list or the board on Hoje; Iniciar uses the agent used last.) (Phone: done on Tarefas › Hoje; desktop still open.)

## Phase 7 — Worktrees in the channel
- [X] T060 API: `GET /api/chats/:id/worktrees` (base, ahead/behind, diff stat, conflict via merge-tree); join / discard refused to non-owners of a shared channel.
- [X] T061 Desktop: Worktrees tab; Alterações picker. "Novo worktree" (opens the Git tab's worktree form), worktree ⋯: "Abrir no Terminal" (a shell in that worktree, `/api/terminals?agent=`), "Abrir pull request" (opens the Git tab's PR flow, which works on the chat's own folder, not the agent's copy).

## Phase 8 — Push
- [X] T070 `devices.push_token`, registration on pairing, minimal push for Precisa de você and Sua vez. Server, relay and phone done: `expo-notifications` added, `registerPush` (apps/mobile/src/push.ts) runs after pairing and skips with a log without an EAS project id. Needs a native rebuild; push reaches phones only once `eas init` sets the project id.

## Phase 9 — Tasks by hand (US10)
- [X] T080 Server: `POST /api/tasks`, `POST /api/tasks/:id/start` (contracts `NewTask`, capabilities `work`, runtime `startOwnTask`), tests in main.test.ts and server-mode.e2e.test.ts.
- [X] T081 Desktop: new task dialog, `N` shortcut, "+" on the Na fila column.
- [X] T082 Phone: new task page (`app/new-task.tsx`, full page with back, not a sheet), "+" in Tarefas, "Nova tarefa" menu row, Iniciar on planned tasks.
