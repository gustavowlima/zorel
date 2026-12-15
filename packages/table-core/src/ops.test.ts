import { describe, expect, test } from "bun:test"
import type { TableOp } from "@zorel/contracts/table"
import { applyOps } from "./ops.ts"
import type { TableError } from "./types.ts"
import { counter, ids, sample } from "./test-helpers.ts"

const run = (t: ReturnType<typeof sample>, ...ops: TableOp[]) => applyOps(t, ops, { idGen: counter("n"), now: 1000, by: "agent:a" })
const errors = (t: ReturnType<typeof sample>, ...ops: TableOp[]) => {
  try { run(t, ...ops) } catch (e) { return (e as TableError).errors }
  throw new Error("expected a failure")
}

describe("applyOps", () => {
  test("addRecord parses by field type, resolving fields by name and options by label", () => {
    const t = sample()
    const { table, created } = run(t, { op: "addRecord", cells: { Title: "Ship", status: "in progress", Date: "2026-12-07" } })
    const r = table.records[0]!
    expect(created.records).toEqual([r.id])
    expect(r.cells).toEqual({ [ids(t).title]: "Ship", [ids(t).status]: ids(t).doing, [ids(t).date]: "2026-12-07" })
    expect([r.createdAt, r.createdBy]).toEqual([1000, "agent:a"])
    expect(t.records).toHaveLength(0) // the input is untouched
  })
  test("setCell edits, empties with null, and refuses a bad value", () => {
    const t = run(sample(), { op: "addRecord", cells: { Title: "a" } }).table
    const [rec, f] = [t.records[0]!.id, ids(t)]
    expect(run(t, { op: "setCell", record: rec, field: "Date", value: "2026-01-02" }).table.records[0]!.cells[f.date]).toBe("2026-01-02")
    expect(run(t, { op: "setCell", record: rec, field: "Title", value: null }).table.records[0]!.cells[f.title]).toBeUndefined()
    expect(errors(t, { op: "setCell", record: rec, field: "Date", value: "tomorrow" })[0]).toMatchObject({ index: 0, code: "bad_value" })
    expect(errors(t, { op: "setCell", record: rec, field: "Status", value: "Blocked" })[0]!.message).toContain("options: To do, In progress, Done")
    expect(errors(t, { op: "setCell", record: "nope", field: "Title", value: "x" })[0]!.code).toBe("unknown_record")
    expect(errors(t, { op: "setCell", record: rec, field: "Nope", value: "x" })[0]!.code).toBe("unknown_field")
  })
  test("number and checkbox fields parse strings; a bad number is refused", () => {
    let t = run(sample(), { op: "addField", name: "Qty", type: "number" }, { op: "addField", name: "Done?", type: "checkbox" }).table
    t = run(t, { op: "addRecord", cells: { Qty: "3,5", "Done?": "yes" } }).table
    expect(Object.values(t.records[0]!.cells)).toEqual([3.5, true])
    expect(errors(t, { op: "setCell", record: t.records[0]!.id, field: "Qty", value: "abc" })[0]!.code).toBe("bad_value")
  })
  test("removeRecord", () => {
    const t = run(sample(), { op: "addRecord", cells: {} }, { op: "addRecord", cells: {} }).table
    expect(run(t, { op: "removeRecord", record: t.records[0]!.id }).table.records.map((r) => r.id)).toEqual([t.records[1]!.id])
  })
  test("addField, renameField and removeField (the field leaves the records and the views)", () => {
    let t = run(sample(), { op: "addField", name: "Owner", type: "text" }).table
    expect(t.fields.at(-1)).toMatchObject({ name: "Owner", type: "text" })
    expect(errors(t, { op: "addField", name: "owner", type: "text" })[0]!.code).toBe("duplicate_name")
    t = run(t, { op: "renameField", field: "Owner", name: "Who" }, { op: "addRecord", cells: { Who: "Ana" } }, { op: "setView", filter: [{ field: "Who", op: "notEmpty" }], hidden: ["Who"] }).table
    t = run(t, { op: "removeField", field: "Who" }).table
    expect(t.fields.map((f) => f.name)).toEqual(["Title", "Status", "Date"])
    expect(t.records[0]!.cells).toEqual({})
    expect([t.views[0]!.filter, t.views[0]!.hidden]).toEqual([[], []])
  })
  test("addField select creates options with palette colours, and only select takes options", () => {
    const t = run(sample(), { op: "addField", name: "Pri", type: "select", options: [{ label: "High", color: "red" }, { label: "Low" }] }).table
    expect(t.fields.at(-1)!.options!.map((o) => [o.label, o.color])).toEqual([["High", "red"], ["Low", "orange"]]) // no colour: the next palette token
    expect(errors(sample(), { op: "addField", name: "X", type: "text", options: [{ label: "a" }] })[0]!.code).toBe("bad_type")
  })
  test("options: add, edit (records keep pointing at the id), remove (cells empty, filters on it go)", () => {
    const base = sample()
    const f = ids(base)
    let t = run(base, { op: "addRecord", cells: { Status: "Done" } }, { op: "setView", filter: [{ field: "Status", op: "is", value: "Done" }] }).table
    t = run(t, { op: "addOption", field: "Status", label: "Blocked", color: "red" }, { op: "editOption", field: "Status", option: "Done", label: "Shipped", color: "purple" }).table
    expect(t.fields[1]!.options!.map((o) => o.label)).toEqual(["To do", "In progress", "Shipped", "Blocked"])
    expect(t.fields[1]!.options![2]).toMatchObject({ id: f.done, color: "purple" })
    expect(t.records[0]!.cells[f.status]).toBe(f.done)
    expect(errors(t, { op: "addOption", field: "Status", label: "shipped" })[0]!.code).toBe("duplicate_name")
    expect(errors(t, { op: "addOption", field: "Title", label: "x" })[0]!.code).toBe("bad_type")
    expect(errors(t, { op: "editOption", field: "Status", option: "zzz", label: "x" })[0]!.code).toBe("unknown_option")
    t = run(t, { op: "removeOption", field: "Status", option: f.done }).table
    expect(t.records[0]!.cells[f.status]).toBeUndefined()
    expect(t.views[0]!.filter).toEqual([])
  })
  test("retypeField converts what it can, reports what it cannot, and needs force to drop", () => {
    let t = run(sample(), { op: "addRecord", cells: { Title: "12" } }, { op: "addRecord", cells: { Title: "abc" } }, { op: "addRecord", cells: { Title: "7" } }).table
    const e = errors(t, { op: "retypeField", field: "Title", type: "number" })[0]!
    expect(e).toMatchObject({ index: 0, code: "cells_not_converted" })
    expect(e.message).toContain("1 of 3")
    const done = run(t, { op: "retypeField", field: "Title", type: "number", force: true })
    expect(done.reports).toEqual([{ index: 0, field: ids(t).title, converted: 2, dropped: 1 }])
    t = done.table
    expect(t.records.map((r) => r.cells[ids(t).title])).toEqual([12, undefined, 7])
  })
  test("retypeField to select makes options from the distinct values; away from select shows the labels", () => {
    let t = run(sample(), { op: "addRecord", cells: { Title: "a" } }, { op: "addRecord", cells: { Title: "b" } }, { op: "addRecord", cells: { Title: "a" } }).table
    t = run(t, { op: "retypeField", field: "Title", type: "select" }).table
    const f = t.fields[0]!
    expect(f.options!.map((o) => o.label)).toEqual(["a", "b"])
    expect(t.records[0]!.cells[f.id]).toBe(t.records[2]!.cells[f.id])
    t = run(t, { op: "retypeField", field: "Title", type: "text" }).table
    expect([t.fields[0]!.options, t.records.map((r) => r.cells[f.id])]).toEqual([undefined, ["a", "b", "a"]])
  })
  test("setView: filter and sort resolve names to ids, a bad condition is refused", () => {
    const t = sample()
    const v = run(t, { op: "setView", name: "Open", filter: [{ field: "Status", op: "isNot", value: "done" }], sort: [{ field: "Date", dir: "desc" }], hidden: ["Date"], widths: { Title: 300 } }).table.views[0]!
    expect(v).toMatchObject({ name: "Open", filter: [{ field: ids(t).status, op: "isNot", value: ids(t).done }], sort: [{ field: ids(t).date, dir: "desc" }], hidden: [ids(t).date], widths: { [ids(t).title]: 300 } })
    expect(errors(t, { op: "setView", filter: [{ field: "Title", op: "gt", value: 1 }] })[0]!.code).toBe("bad_condition")
    expect(errors(t, { op: "setView", view: "nope", name: "x" })[0]!.code).toBe("unknown_view")
  })
  test("a batch is all or nothing and every failure is listed with its index", () => {
    const t = sample()
    try {
      run(t, { op: "addRecord", cells: { Title: "ok" } }, { op: "setCell", record: "x", field: "Title", value: "y" }, { op: "removeField", field: "Nope" })
      throw new Error("should fail")
    } catch (e) {
      expect((e as TableError).errors.map((x) => [x.index, x.code])).toEqual([[1, "unknown_record"], [2, "unknown_field"]])
    }
    expect(t.records).toHaveLength(0)
  })
  test("the batch is capped at 100 ops", () => {
    const ops = Array.from({ length: 101 }, () => ({ op: "addRecord", cells: {} }) as TableOp)
    expect(() => applyOps(sample(), ops)).toThrow("at most 100")
    expect(applyOps(sample(), ops.slice(0, 100)).table.records).toHaveLength(100)
  })
  test("a table with a field of an unknown type is read-only", () => {
    const t = sample()
    t.fields.push({ id: "z", name: "Z", type: "rollup" })
    expect(errors(t, { op: "addRecord", cells: {} })[0]!.code).toBe("read_only")
  })
})
