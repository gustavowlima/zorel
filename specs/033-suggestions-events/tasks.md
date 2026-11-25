# 033 tasks

## phase 1 — calendar (done 2026-11-25)

- [x] T1 schema: `signals` table; suggestions + source, kind, signalId, brief, expiresAt; migration drops old rows (dev)
- [x] T2 db.ts: recordSignal, signalsOf, pruneSignals, suggestionsOn; addSuggestion new fields; suggestionsOf hides expired
- [x] T3 detectors/types.ts, meeting-soon.ts, meeting-ended.ts
- [x] T4 suggestions.ts: calendarSignals, scanPerson, scanAll, SuggestionRunner (10 min), startText; remove routine, zorel_suggest, zorelExtra (runtime.ts)
- [x] T5 agenda.ts `readerFor` shared by agenda routes and the runner
- [x] T6 contracts Suggestion kind/expiresAt, `bun run schema`
- [x] T7 tests: suggestions.test.ts (detectors, normalization, runner two people/disabled/unconnected/dedupe/hidden, expiry, start text); main.test no routine/tool
- [ ] T8 clients: show kind icon (calendar) and time; hide on expiresAt locally

## phase 2

- [ ] MCP watches → recordSignal; email_unanswered, issue_assigned detectors
- [ ] internal signals (task.done, approvals) + activity view over signals
