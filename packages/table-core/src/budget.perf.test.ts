// Timing budgets: wall-clock ceilings, not part of the default `bun run test`. Run them on an idle machine with `bun run test:perf`.
import { expect, test } from "bun:test"
import * as Y from "yjs"
import { applyOps } from "./ops.ts"
import { parseTable, serialize } from "./json.ts"
import { readPage } from "./outline.ts"
import { sample } from "./test-helpers.ts"
import { readTable, updateOf, writeCells } from "./yjs.ts"
import { visibleRecords } from "./view.ts"
import type { TableOp } from "@zorel/contracts/table"

const N = 5000
const timed = <T,>(f: () => T): [T, number] => { const t0 = performance.now(); const v = f(); return [v, performance.now() - t0] }
// Generous ceilings (a slow CI box is several times a laptop): they catch a quadratic step, not a slow disk.
const CEILING = 1500

test(`${N} records: ops, json, yjs, filter and sort stay inside the budget`, () => {
  const base = sample()
  const batches = Array.from({ length: N / 100 }, (_, b) => Array.from({ length: 100 }, (_, i): TableOp => ({ op: "addRecord", cells: { Title: `row ${b * 100 + i}`, Status: ["To do", "In progress", "Done"][i % 3]!, Date: `2026-0${1 + (i % 9)}-1${i % 10}` } })))
  const [table, tOps] = timed(() => batches.reduce((t, ops) => applyOps(t, ops).table, base))
  expect(table.records).toHaveLength(N)
  const [text, tJson] = timed(() => serialize(table))
  const [back, tParse] = timed(() => parseTable(text).table)
  expect(back.records).toHaveLength(N)
  const [doc, tWrite] = timed(() => { const d = new Y.Doc(); Y.applyUpdate(d, updateOf(table)); return d })
  const [read, tRead] = timed(() => readTable(doc))
  expect(read.records).toHaveLength(N)
  const [, tCell] = timed(() => writeCells(doc, [[table.records[2500]!.id, table.fields[0]!.id, "edited"]]))
  const [page, tView] = timed(() => readPage(table, { filter: [{ field: "Status", op: "is", value: "Done" }], sort: [{ field: "Date", dir: "asc" }, { field: "Title", dir: "desc" }], limit: 50 }))
  expect(page.matched).toBeGreaterThan(1600)
  const [, tSort] = timed(() => visibleRecords(table, { filter: [], sort: [{ field: table.fields[0]!.id, dir: "asc" }] }))
  console.info(`perf table-core ${N} records: ops ${tOps.toFixed(1)}, json ${tJson.toFixed(1)}, parse ${tParse.toFixed(1)}, write ${tWrite.toFixed(1)}, read ${tRead.toFixed(1)}, view ${tView.toFixed(1)}, sort ${tSort.toFixed(1)} ms (ceiling ${CEILING} each); one cell ${tCell.toFixed(2)} ms (ceiling 50)`)
  for (const ms of [tOps, tJson, tParse, tWrite, tRead, tView, tSort]) expect(ms).toBeLessThan(CEILING)
  expect(tCell).toBeLessThan(50)
})
