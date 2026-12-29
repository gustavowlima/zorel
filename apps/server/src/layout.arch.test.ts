import { expect, test } from "bun:test"
import { readdirSync } from "node:fs"

// Where a server file goes: in the folder of its subject (agenda/, git/, routines/…), with its test beside it. Inside a
// folder imports are relative; from one folder to another they are `#server/<folder>/<file>`. A file stays loose in src/
// only as an entry point, the store, or the front of a folder with its name (runtime.ts and runtime/).
// http/ (routes), repo/ (queries) and turn-tools/ (the agents' tools) are layers: each has one table that joins its files.

const STAY = ["db", "engines", "entry", "main", "migrate", "runtime", "schema", "secrets"]

/** Loose files, with their tests, that still wait for their folder. This list only gets shorter. */
const TO_MOVE = `
  access audit changes chat command connections connector-accounts context download file-skills gateway held hub
  learned-owner memory-scorecard oauth observability page-files page-sync permissions route-helpers
  route-recorder scoped-run server-ready teach text tool-roundtrips tools vectors visibility
`
  .split(/\s+/)
  .filter(Boolean)

test("a new file goes in the folder of its subject, not loose in src/", () => {
  const loose = readdirSync(import.meta.dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".arch.test.ts"))
  expect([...new Set(loose.map((f) => f.split(".")[0]!))].sort()).toEqual([...STAY, ...TO_MOVE].sort())
})
