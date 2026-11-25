# 033 — Event-driven suggestions

status: phase 1 (calendar) implemented · 2026-11-25 · replaces spec 030 D11's 8am routine

## Decisions

- **D1 Three layers.** (1) sources = the person's own data, normalized; (2) detectors = pure deterministic rules, no AI, one small module per kind; (3) AI only when the person presses Iniciar, with full context in the first message.
- **D2 Central signals log.** Every source's data passes through ONE place: the `signals` table, written only by `recordSignal()` (db.ts). Sources never make suggestions; detectors never read sources. The same log is what a future Notificações history / "atividade" view and Iniciar's context read.
- **D3 No routine, no zorel_suggest.** The "Sugestões das suas contas" routine, its prompt, the `zorel_suggest` tool and Zorel's extra read-tools policy are deleted. The setting toggle (`suggestions:<person>` = "1") gates the runner.
- **D4 Dedupe.** A suggestion's key is the signal key + kind, unique per owner + source; never re-created (hidden stays hidden). Expired ones drop out of the list.
- **D5 Templates server-side.** Titles/details are short Portuguese strings the clients show as is; the Iniciar brief is English (model-facing).
- **D6 Dev: no data migration.** Old routine-made suggestions are dropped by the migration.
- **D7 Push unchanged.** A suggestion never pushes.

## Data model

`signals`: id, personId, source (`google-calendar`; later `mcp:<server>`, `zorel`), kind (`event.upcoming`, `event.ended`; later `mail.received`, `issue.assigned`, `task.done`), key (stable id at the source), at (when it happens/happened), payload (small JSON), createdAt. Unique (personId, source, kind, key); a re-read updates at + payload (a moved meeting). Pruned after 30 days by the runner.

`suggestions` gains: source, kind, signalId, brief (Iniciar message), expiresAt. Unique (ownerId, source, sourceKey).

Contracts `Suggestion` gains optional `kind` and `expiresAt`.

## Sources

| source | writes | when |
|---|---|---|
| google-calendar (google.ts via the shared agenda reader, cache respected) | `event.upcoming` (at = start) for meetings not started; `event.ended` (at = end) for ended ones. payload: title, start, end, link, people (without the account's own e-mail). Meetings the person declined are skipped. | every 10 min, window now ± 2h, people with suggestions on + Google connected |

## Detectors

| module | reads | rule | title | expires |
|---|---|---|---|---|
| detectors/meeting-soon.ts | event.upcoming | others attending, starts within 2h | `Preparar a reunião: <title> (<hh:mm>)` | at start |
| detectors/meeting-ended.ts | event.ended | others attending, ended within 2h | `Registrar decisões de <title>` | end + 12h |

Signature: `(signals, { now, zone }) → Candidate[]`. Registry: `DETECTORS` in suggestions.ts.

## FRs

- FR-1 The runner (`SuggestionRunner` layer) runs every 10 min; with nobody qualifying it reads nothing.
- FR-2 Turning the setting on runs one pass for that person at once.
- FR-3 A new suggestion publishes the "tasks" list change (clients reload Hoje).
- FR-4 Iniciar sends `title + brief`: meeting facts (title, time, attendees, link) and what to do (meeting_soon: prepare an agenda from recent e-mails with these people, last notes, open tasks; meeting_ended: decisions and next steps). The agent uses the person's own connectors as in any chat.
- FR-5 `GET /api/suggestions` hides expired ones.

## Later phases

- MCP connector watches (routines.ts watches) and internal events (task done, approvals) write through `recordSignal()`.
- Detectors `email_unanswered`, `issue_assigned`.
- A detector pass on new signals (not only after the calendar sync).
