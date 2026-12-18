// The pure edits the editor makes, over a starter table: records, fields, type changes, hiding, sorting and option edits.
import { starterTable, visibleRecords, viewFields, type Table } from "@zorel/table-core"
import { describe, expect, test } from "vitest"
import * as edit from "./edits"

let n = 0
const gen = () => `id${++n}`
const fresh = (): Table => starterTable(gen)
const by = "person:t"
const [TITLE, STATUS, DATE] = ["Title", "Status", "Date"]
const idOf = (t: Table, name: string) => t.fields.find((f) => f.name === name)!.id
const option = (t: Table, label: string) => t.fields.find((f) => f.name === STATUS)!.options!.find((o) => o.label === label)!

describe("records", () => {
  test("add, duplicate and remove", () => {
    let t = fresh()
    const a = edit.addRecord(t, by, { [idOf(t, TITLE)]: "One" })
    t = a.table
    const b = edit.duplicateRecord(t, a.id, by)
    expect(b.table.records.map((r) => r.cells[idOf(t, TITLE)])).toEqual(["One", "One"])
    expect(edit.removeRecord(b.table, a.id, by).records).toHaveLength(1)
  })
  test("withCell sets and clears without touching the input", () => {
    const t = edit.addRecord(fresh(), by).table
    const [r, f] = [t.records[0]!.id, idOf(t, TITLE)]
    const set = edit.withCell(t, r, f, "x")
    expect(set.records[0]!.cells[f]).toBe("x")
    expect(t.records[0]!.cells[f]).toBeUndefined()
    expect(edit.withCell(set, r, f, null).records[0]!.cells[f]).toBeUndefined()
  })
})

describe("fields", () => {
  test("add, rename and refuse a duplicate name", () => {
    const { table, id } = edit.addField(fresh(), "Notes", "text", by)
    expect(table.fields.at(-1)!.id).toBe(id)
    expect(edit.renameField(table, id, "Remarks", by).fields.at(-1)!.name).toBe("Remarks")
    expect(() => edit.renameField(table, id, "title", by)).toThrow(/already exists/)
  })
  test("a fresh name skips the taken ones", () => {
    const t = edit.addField(fresh(), "Field 4", "text", by).table
    expect(edit.freshName(t, (k) => `Field ${k}`)).toBe("Field 5")
  })
  test("changing the type reports what would be emptied and applies it", () => {
    const start = fresh()
    const title = start.fields[0]!.id
    let t = edit.addRecord(start, by, { [title]: "x" }).table
    t = edit.addRecord(t, by, { [title]: "12" }).table
    const r = edit.retypeField(t, title, "number", by)
    expect(r).toMatchObject({ dropped: 1, total: 2 })
    expect(r.table.records.map((x) => x.cells[title])).toEqual([undefined, 12])
  })
  test("deleting counts the values it removes", () => {
    const start = fresh()
    const t = edit.addRecord(start, by, { [start.fields[0]!.id]: "x" }).table
    expect(edit.valuesIn(t, t.fields[0]!.id)).toBe(1)
    expect(edit.removeField(t, t.fields[0]!.id, by).fields.map((f) => f.name)).not.toContain(TITLE)
  })
})

describe("the view", () => {
  test("hide and show a field", () => {
    const t = fresh()
    const view = t.views[0]!.id
    const hidden = edit.setHidden(t, view, idOf(t, DATE), true, by)
    expect(viewFields(hidden, hidden.views[0]!).map((f) => f.name)).toEqual([TITLE, STATUS])
    const shown = edit.setHidden(hidden, view, idOf(t, DATE), false, by)
    expect(viewFields(shown, shown.views[0]!)).toHaveLength(3)
  })
  test("sort orders the rows, empties last, and clears", () => {
    let t = fresh()
    const title = idOf(t, TITLE)
    for (const v of ["b", "", "a"]) t = edit.addRecord(t, by, v ? { [title]: v } : {}).table
    const view = t.views[0]!.id
    const asc = edit.setSort(t, view, [{ field: title, dir: "asc" }], by)
    expect(visibleRecords(asc, asc.views[0]!).map((r) => r.cells[title])).toEqual(["a", "b", undefined])
    const desc = edit.setSort(t, view, [{ field: title, dir: "desc" }], by)
    expect(visibleRecords(desc, desc.views[0]!).map((r) => r.cells[title])).toEqual(["b", "a", undefined])
    expect(edit.setSort(asc, view, [], by).views[0]!.sort).toEqual([])
  })
  test("a width is stored on the view, rounded", () => {
    const t = fresh()
    expect(edit.setWidth(t, t.views[0]!.id, t.fields[0]!.id, 200.4, by).views[0]!.widths).toEqual({ [t.fields[0]!.id]: 200 })
  })
})

describe("options", () => {
  test("create returns the option; a duplicate name is refused", () => {
    const t = fresh()
    const status = idOf(t, STATUS)
    const { table, option: o } = edit.addOption(t, status, "Blocked", by)
    expect(o.label).toBe("Blocked")
    expect(table.fields.find((f) => f.id === status)!.options).toHaveLength(4)
    expect(() => edit.addOption(table, status, "blocked", by)).toThrow(/already exists/)
  })
  test("rename and recolour keep the id, so cells keep their value", () => {
    let t = fresh()
    const status = idOf(t, STATUS)
    const done = option(t, "Done")
    t = edit.addRecord(t, by, { [status]: done.id }).table
    t = edit.editOption(t, status, done.id, { label: "Shipped", color: "purple" }, by)
    expect(option(t, "Shipped")).toMatchObject({ id: done.id, color: "purple" })
    expect(t.records[0]!.cells[status]).toBe(done.id)
  })
  test("delete empties the cells that held it and says how many did", () => {
    let t = fresh()
    const status = idOf(t, STATUS)
    const done = option(t, "Done")
    t = edit.addRecord(edit.addRecord(t, by, { [status]: done.id }).table, by, { [status]: done.id }).table
    expect(edit.optionUse(t, status, done.id)).toBe(2)
    t = edit.removeOption(t, status, done.id, by)
    expect(edit.optionUse(t, status, done.id)).toBe(0)
    expect(t.records.every((r) => r.cells[status] === undefined)).toBe(true)
  })
  test("an unknown colour is refused", () => {
    const t = fresh()
    expect(() => edit.editOption(t, idOf(t, STATUS), option(t, "Done").id, { color: "magenta" }, by)).toThrow()
  })
})

test("search and diff helpers live elsewhere; reasonOf reads a table error", () => {
  try {
    edit.renameField(fresh(), "nope", "x", by)
  } catch (e) {
    expect(edit.reasonOf(e)).toMatch(/no field/)
  }
})
