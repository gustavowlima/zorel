# 065 WhatsApp: tasks

In order; each line leaves the repo working.

- [x] T1 Spec and map (`spec.md`)
- [x] T2 The program: line protocol, session, message shapes, tests (`native/whatsapp`)
- [x] T3 Its README, `PROTOCOL.md`, `LICENSE`, and the build script with notices (`apps/server/scripts/whatsapp.ts`)
- [x] T4 Contracts: shapes, endpoints, capabilities
- [x] T5 Storage: tables, migration with the privacy trigger, repo; reset, import and removed people
- [x] T6 `program.ts`, `protocol.ts`, `numbers.ts`: run, watch, link, erase
- [x] T7 `rules.ts`, `incoming.ts`, `outgoing.ts`: privacy, pause, pace, limits
- [x] T8 `handover.ts`, `words.ts` and the agents' tools, with approvals
- [x] T9 Routes, audit entries, interface words
- [x] T10 Changelogs, agent memory, notices; all checks

- [x] T11 Linking and limits in Settings › Connectors
- [x] T12 The screen: every connection in one list, the conversation, approvals, notes, taking over (`apps/web/src/screens/desk`)

## After this stage

- [ ] The owner links a test number (steps in `native/whatsapp/README.md`)
- [x] Voice messages turned into text (`whatsapp/voice.ts`, `speech/`)
- [x] Playing a voice message, its words folded under it (`desk/voice.tsx`)
- [ ] Photos and files; quoting
- [ ] A team on one number; reactions, deletions, groups
- [ ] Ship the program with the desktop app, the server release and the container (`native/whatsapp/README.md`, "Releases")
