import { describe, expect, test } from "bun:test"
import * as Y from "yjs"
import { applyOps } from "./ops.ts"
import { observeTable, orderOf, readTable, recordsOf, updateOf, versionOf, writeCells, writeTable } from "./yjs.ts"
import { counter, ids, sample } from "./test-helpers.ts"
import type { TableOp } from "@zorel/contracts/table"

const edit = (doc: Y.Doc, ...ops: TableOp[]) => writeTable(doc, applyOps(readTable(doc), ops, { idGen: counter(`g${Math.random().toString(36).slice(2, 5)}`), now: 1 }).table, "test")
const docOf = (t = sample()) => { const d = new Y.Doc(); Y.applyUpdate(d, updateOf(t)); return d }
const sync = (a: Y.Doc, b: Y.Doc) => { Y.applyUpdate(a, Y.encodeStateAsUpdate(b)); Y.applyUpdate(b, Y.encodeStateAsUpdate(a)) }

describe("table in yjs", () => {
  test("write then read gives the same table", () => {
    const t = applyOps(sample(), [{ op: "addRecord", id: "r1", cells: { Title: "a", Date: "2026-01-01" } }, { op: "addRecord", id: "r2", cells: { Status: "Done" } }], { now: 1, by: "p" }).table
    expect(readTable(docOf(t))).toEqual(t)
  })
  test("a write sets only what changed (one cell = one key)", () => {
    const doc = docOf(applyOps(sample(), [{ op: "addRecord", id: "r1", cells: { Title: "a" } }], { now: 1 }).table)
    const log: string[] = []
    doc.getMap("records").observeDeep((evs) => {
      for (const e of evs) log.push(...[...e.keys.keys()].map(String))
    })
    edit(doc, { op: "setCell", record: "r1", field: "Date", value: "2026-05-05" })
    expect(log).toEqual([`c:${ids(sample()).date}`])
  })
  test("two writers editing different cells of one record both land", () => {
    const base = docOf(applyOps(sample(), [{ op: "addRecord", id: "r1", cells: {} }], { now: 1 }).table)
    const [a, b] = [new Y.Doc(), new Y.Doc()]
    Y.applyUpdate(a, Y.encodeStateAsUpdate(base)); Y.applyUpdate(b, Y.encodeStateAsUpdate(base))
    edit(a, { op: "setCell", record: "r1", field: "Title", value: "from a" })
    edit(b, { op: "setCell", record: "r1", field: "Date", value: "2026-02-02" })
    sync(a, b)
    const [ra, rb] = [readTable(a).records[0]!, readTable(b).records[0]!]
    expect(ra.cells).toEqual(rb.cells)
    expect(ra.cells).toEqual({ [ids(sample()).title]: "from a", [ids(sample()).date]: "2026-02-02" })
  })
  test("the same cell is last-writer-wins and both converge; concurrent new records both appear", () => {
    const base = docOf(applyOps(sample(), [{ op: "addRecord", id: "r1", cells: {} }], { now: 1 }).table)
    const [a, b] = [new Y.Doc(), new Y.Doc()]
    Y.applyUpdate(a, Y.encodeStateAsUpdate(base)); Y.applyUpdate(b, Y.encodeStateAsUpdate(base))
    edit(a, { op: "setCell", record: "r1", field: "Title", value: "A" }, { op: "addRecord", id: "ra", cells: {} })
    edit(b, { op: "setCell", record: "r1", field: "Title", value: "B" }, { op: "addRecord", id: "rb", cells: {} })
    sync(a, b)
    expect(readTable(a)).toEqual(readTable(b))
    expect(readTable(a).records.map((r) => r.id).sort()).toEqual(["r1", "ra", "rb"])
  })
  test("remove and schema ops reach the doc; writeCells is one undo step", () => {
    const doc = docOf(applyOps(sample(), [{ op: "addRecord", id: "r1", cells: { Title: "a" } }], { now: 1 }).table)
    const undo = new Y.UndoManager([recordsOf(doc), orderOf(doc)], { trackedOrigins: new Set(["me"]) })
    writeCells(doc, [["r1", ids(sample()).title, "b"], ["r1", ids(sample()).date, "2026-01-01"]], "me")
    expect(readTable(doc).records[0]!.cells[ids(sample()).title]).toBe("b")
    undo.undo()
    expect(readTable(doc).records[0]!.cells).toEqual({ [ids(sample()).title]: "a" })
    edit(doc, { op: "removeRecord", record: "r1" }, { op: "removeField", field: "Date" }, { op: "addOption", field: "Status", label: "Blocked" })
    const t = readTable(doc)
    expect([t.records.length, t.fields.map((f) => f.name), t.fields[1]!.options!.length]).toEqual([0, ["Title", "Status"], 4])
  })
  test("observeTable fires for cell, schema and order changes, and stops", () => {
    const doc = docOf()
    let n = 0
    const stop = observeTable(doc, () => n++)
    edit(doc, { op: "addRecord", id: "r1", cells: {} })
    edit(doc, { op: "setCell", record: "r1", field: "Title", value: "x" })
    edit(doc, { op: "renameField", field: "Title", name: "Name" })
    expect(n).toBe(3)
    stop()
    edit(doc, { op: "removeRecord", record: "r1" })
    expect(n).toBe(3)
  })
  test("versionOf grows with every change", () => {
    const doc = docOf()
    const v = versionOf(doc)
    edit(doc, { op: "addRecord", cells: {} })
    expect(versionOf(doc)).toBeGreaterThan(v)
  })
})
