import { expect, test } from "bun:test"
import { readdirSync } from "node:fs"

// Where a server file goes: in the folder of its subject (agenda/, git/, routines/…), with its test beside it. Inside a
// folder imports are relative; from one folder to another they are `#server/<folder>/<file>`. A file stays loose in src/
// only as an entry point, the store, or the front of a folder with its name (runtime.ts and runtime/).
// http/ (routes), repo/ (queries) and turn-tools/ (the agents' tools) are layers: each has one table that joins its files.

const STAY = ["db", "engines", "entry", "main", "migrate", "runtime", "schema", "secrets"]

/** Loose files, with their tests, that still wait for their folder. This list only gets shorter. */
const TO_MOVE = `
  access access-matrix accounts agenda agenda-event agenda-live agenda-routes agent-draft agent-teams
  agents-only approval-words audit auth browser browser-guard browser-tools bundle chain changes chat chat-model
  chat-recovery-events clone cloud command computer connections connector-accounts context db-location desktop
  desktop-apps device-capabilities devices download egress-proxy file-routes file-skills find flows folders
  fs-ops gateway git git-run github google held hub installed-apps learned-owner live-sessions long-work
  memory-scorecard oauth observability page-files page-sync pairing passwords pause permissions phone-link
  phone-routes preview pricing procs push range relay-address relay-bridge relay-devices relay-socket
  relay-start reminders request-tasks reset route-helpers route-recorder route-variants router routine-fibers
  routine-runs routines routines-limits schedule scoped-run server-mode server-ready server-routes
  server-version sheet-read ssh storage suggestions task-hand-off tasks teach team team-lead team-routes
  telegram terminals text time-profile tool-roundtrips tool-search tools trace transfer vault vectors visibility
  web web-access web-profile web-push workspace
`
  .split(/\s+/)
  .filter(Boolean)

test("a new file goes in the folder of its subject, not loose in src/", () => {
  const loose = readdirSync(import.meta.dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".arch.test.ts"))
  expect([...new Set(loose.map((f) => f.split(".")[0]!))].sort()).toEqual([...STAY, ...TO_MOVE].sort())
})
