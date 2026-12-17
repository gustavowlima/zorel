import type { Thread } from "@zorel/client"
import type { Field, TableRecord } from "@zorel/table-core"
import { expect, test } from "vitest"
import { anchorOf, goneOf, marksOf, rankOf, type TableAnchor } from "./comment-anchors"

const fields: Field[] = [{ id: "f1", name: "Title", type: "text" }, { id: "f2", name: "Qty", type: "number" }]
const rec = (id: string, cells: TableRecord["cells"] = {}): TableRecord => ({ id, cells }) as TableRecord
const th = (id: string, anchor: Partial<TableAnchor>, over: Partial<Thread> = {}) => ({ id, anchor: { kind: "table", v: 1, record: "r1", ...anchor } as TableAnchor, status: "open", orphaned: false, ...over }) as Pick<Thread, "id" | "anchor" | "status" | "orphaned">

test("anchors are ids with a quote of what was seen", () => {
  const r = rec("r1", { f1: "Acme", f2: 3 })
  expect(anchorOf(fields, r)).toEqual({ kind: "table", v: 1, record: "r1", quote: "Acme" })
  expect(anchorOf(fields, r, fields[1])).toEqual({ kind: "table", v: 1, record: "r1", field: "f2", quote: "Acme · Qty: 3" })
  expect(anchorOf(fields, r, fields[0])).toMatchObject({ quote: "Title: Acme" })
  expect(anchorOf(fields, rec("r2"), fields[0])).toEqual({ kind: "table", v: 1, record: "r2", field: "f1", quote: "Title" })
})

test("markers: open threads only, records apart from cells, resolved and orphaned draw none", () => {
  const marks = marksOf([th("a", {}), th("b", { field: "f1" }), th("c", { field: "f1" }), th("d", {}, { status: "resolved" }), th("e", { record: "r9" }, { orphaned: true })])
  expect([...marks.rows.keys()]).toEqual(["r1"])
  expect(marks.cells.get("r1:f1")?.ids).toEqual(["b", "c"])
})

test("gone: a missing record or field orphans; a record the view hides is still in the table", () => {
  const table = { records: [rec("r1")], fields }
  expect([...goneOf([th("a", { record: "r1" }), th("b", { record: "r2" }), th("c", { field: "f9" }), th("d", { field: "f2" })], table)]).toEqual(["b", "c"])
  expect(goneOf([], { records: [], fields: [] }).size).toBe(0)
})

test("rank follows the shown rows; a record the rows do not show has none", () => {
  const rows = [rec("r2"), rec("r1")]
  const at = (a: Partial<TableAnchor>) => rankOf({ kind: "table", v: 1, record: "r1", ...a }, rows, fields)!
  expect(at({})).toBeLessThan(at({ field: "f1" }))
  expect(at({ field: "f2" })).toBeLessThan(2)
  expect(at({ record: "r2" })).toBeLessThan(at({}))
  expect(rankOf({ kind: "table", v: 1, record: "zz" }, rows, fields)).toBeUndefined()
})
