2026-11-08 | purpose: general agent platform (any kind of agent and work), code is one capability | user wants Zorel to be a general agent platform, not code-only
2026-11-10 | mobile in scope: native Expo app + server with team, direct connection first, relay later | user decision
2026-11-10 | server/mobile design decisions recorded (auth, devices, push relay, browser stream) | user answers after research
2026-11-11 | Better Auth chosen for the team server's identity core | user decision after comparison and spike
2026-11-17 | the native client is the only interface; stack and CI lines updated | cutover (spec 022 Phase 6)
2026-11-30 | stack and CI lines: Tauri + React replaces GPUI; Velopack release job removed | spec 036 phase 4b cleanup
2026-11-30 | stack line: whole UI in apps/web, Rust shell alone in apps/desktop; packages/app removed | UI folded into apps/web
2026-11-30 | typecheck is `bun check -p` over server, mobile, relay, contracts; desktop.yml splits Rust matrix from a single JS job; contracts index.ts split by topic | repo rule (never tsc), cheaper CI, smaller files
2026-12-05 | spec 038 module architecture drafted (small core + modules on a frozen contract, ports, events between modules, MCP only toward agents); awaiting owner approval | owner asked for a modular platform not tied to one feature; meeting transcription is the first module (spec 039)
2026-12-15 | ci.yml gets a web job (check:app, apps/web vitest) for the shared cores that desktop.yml's paths don't list | a doc/sheet/board/table/comment change ran no web type or unit check
2026-12-29 | pairing codes and invite links have one rule, contracts `invite.ts` (server, web through @zorel/client, phone); which addresses count as a server stays with each client. Routines read dates from `agenda/time` and `agenda/format`; `routines/dates.ts` is gone | the same rule was written three times and could drift
