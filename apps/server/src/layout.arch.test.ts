import { expect, test } from "bun:test"
import { readdirSync } from "node:fs"

// Where a server file goes: in the folder of its subject (agenda/, git/, routines/…), with its test beside it. Inside a
// folder imports are relative; from one folder to another they are `#server/<folder>/<file>`. A file stays loose in src/
// only as an entry point, the store, or the front of a folder with its name (runtime.ts and runtime/).
// http/ (routes), repo/ (queries) and turn-tools/ (the agents' tools) are layers: each has one table that joins its files.

const STAY = ["db", "engines", "entry", "main", "migrate", "runtime", "schema", "secrets"]

/** Loose files, with their tests, that still wait for their folder. This list only gets shorter. */
const TO_MOVE = `
  access accounts agent-draft agent-teams agents-only approval-words audit browser browser-guard browser-tools
  bundle chain changes chat chat-model chat-recovery-events command connections connector-accounts context
  db-location download egress-proxy file-routes file-skills find folders fs-ops gateway held hub learned-owner
  long-work memory-scorecard oauth observability page-files page-sync pause permissions preview pricing procs
  range request-tasks reset route-helpers route-recorder router scoped-run server-ready sheet-read storage
  task-hand-off tasks teach team team-lead terminals text tool-roundtrips tool-search tools trace transfer vault
  vectors visibility workspace
`
  .split(/\s+/)
  .filter(Boolean)

test("a new file goes in the folder of its subject, not loose in src/", () => {
  const loose = readdirSync(import.meta.dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".arch.test.ts"))
  expect([...new Set(loose.map((f) => f.split(".")[0]!))].sort()).toEqual([...STAY, ...TO_MOVE].sort())
})
