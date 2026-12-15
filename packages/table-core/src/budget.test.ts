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

test(`${N} records: ops, json, yjs, filter and sort are all there and read back right`, () => {
  const base = sample()
  const batches = Array.from({ length: N / 100 }, (_, b) => Array.from({ length: 100 }, (_, i): TableOp => ({ op: "addRecord", cells: { Title: `row ${b * 100 + i}`, Status: ["To do", "In progress", "Done"][i % 3]!, Date: `2026-0${1 + (i % 9)}-1${i % 10}` } })))
  const table = batches.reduce((t, ops) => applyOps(t, ops).table, base)
  expect(table.records).toHaveLength(N)
  const text = serialize(table)
  const back = parseTable(text).table
  expect(back.records).toHaveLength(N)
  const doc = new Y.Doc()
  Y.applyUpdate(doc, updateOf(table))
  const read = readTable(doc)
  expect(read.records).toHaveLength(N)
  writeCells(doc, [[table.records[2500]!.id, table.fields[0]!.id, "edited"]])
  const page = readPage(table, { filter: [{ field: "Status", op: "is", value: "Done" }], sort: [{ field: "Date", dir: "asc" }, { field: "Title", dir: "desc" }], limit: 50 })
  expect(page.matched).toBeGreaterThan(1600)
  expect(visibleRecords(table, { filter: [], sort: [{ field: table.fields[0]!.id, dir: "asc" }] })).toHaveLength(N)
})
