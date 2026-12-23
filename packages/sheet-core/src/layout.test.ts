import { describe, expect, test } from "bun:test"
import { RULE_TESTS, type SheetOp } from "@zorel/contracts/sheet"
import * as Y from "yjs"
import { applyOps } from "./ops"
import { ruleStyler } from "./rules"
import { parseStyle } from "./style"
import { at, book } from "./test-helpers"
import { cellKey, type Tab, type Workbook } from "./types"
import { CONDITIONS } from "./view"
import { readWorkbook, writeWorkbook } from "./yjs"

const first = (wb: Workbook): Tab => wb.tabs[wb.tabOrder[0]!]!
const run = (wb: Workbook, ...ops: SheetOp[]) => applyOps(wb, ops).workbook
const name = first(book()).name
const move = (axis: "rows" | "cols", from: number, count: number, to: number): SheetOp => ({ op: "move", tab: name, axis, at: from, count, to })
const look = (wb: Workbook, r: number, c: number) => {
  const tab = first(wb)
  return parseStyle(ruleStyler(tab, "en")?.(r, c, tab.cells[cellKey(tab.rows[r]!, tab.cols[c]!)]?.s, tab.cells[cellKey(tab.rows[r]!, tab.cols[c]!)]?.v ?? null))
}

describe("move", () => {
  test("a block lands in front of the place asked, either way", () => {
    const wb = book({ A1: 1, A2: 2, A3: 3, A4: 4 })
    const column = (next: Workbook) => [1, 2, 3, 4].map((r) => at(next, `A${r}`))
    expect(column(run(wb, move("rows", 1, 2, 4)))).toEqual([3, 1, 2, 4])
    expect(column(run(wb, move("rows", 3, 2, 1)))).toEqual([3, 4, 1, 2])
    expect(column(run(wb, move("rows", 2, 2, 3)))).toEqual([1, 2, 3, 4]) // onto itself
    expect(() => run(wb, move("rows", 1, 1, 9999))).toThrow()
  })
  test("a formula follows its cell, and a range keeps its block when an end of it moves", () => {
    const wb = book({ A1: 1, A2: 2, A3: 3, B1: "=A3", C1: "=SUM(A1:A3)" })
    expect(at(run(wb, move("rows", 3, 1, 2)), "B1")).toBe(3)
    const out = run(wb, move("rows", 3, 1, 10)) // the last row of the range leaves: what stays is summed
    expect([at(out, "B1"), at(out, "C1")]).toEqual([3, 3])
    expect(at(run(wb, move("rows", 2, 1, 1)), "C1")).toBeNull() // the formula itself moved down with row 1
    expect(at(run(wb, move("rows", 2, 1, 1)), "C2")).toBe(4) // rows 1 and 3 of the block, the moved one is above it
  })
  test("deleting the end of a range is still #REF!, as before", () => {
    const wb = run(book({ A1: 1, B1: 2, C1: "=SUM(A1:B1)" }), { op: "delete_cols", tab: name, at: 2, count: 1 })
    expect(at(wb, "B1")).toEqual({ error: "#REF!" } as never)
  })
})

describe("hide, size and freeze", () => {
  test("hide and show, and never the whole sheet", () => {
    const wb = run(book({ A1: 1 }), { op: "hide", tab: name, axis: "cols", at: 2, count: 2 }, { op: "unhide", tab: name, axis: "cols", at: 3, count: 1 })
    expect(first(wb).hiddenCols).toEqual({ [first(wb).cols[1]!]: true })
    expect(() => run(wb, { op: "hide", tab: name, axis: "cols", at: 1, count: first(wb).cols.length })).toThrow("visible")
  })
  test("sizes are set and reset, a freeze of zero lets go", () => {
    const wb = run(book({ A1: 1 }), { op: "resize", tab: name, axis: "rows", at: 1, count: 2, size: 60 }, { op: "resize", tab: name, axis: "rows", at: 1, count: 1, size: null }, { op: "freeze", tab: name, rows: 0, cols: 2 })
    expect(first(wb).heights).toEqual({ [first(wb).rows[1]!]: 60 })
    expect(first(wb).freeze).toEqual({ rows: 0, cols: 2 })
  })
})

describe("cell types", () => {
  const list = (range: string, options: string[], id?: string): SheetOp => ({ op: "cell_type", range, type: "list", options, ...(id ? { list: id } : {}) })
  test("the same options are one dropdown, naming it changes them for every cell", () => {
    const wb = run(book({ A1: "x" }), list("A1", ["a", "b"]), list("B1:B2", ["a", "b"]))
    const [id] = Object.keys(first(wb).lists!)
    expect(first(wb).lists).toEqual({ [id!]: ["a", "b"] })
    expect(first(run(wb, list("A1", ["c"], id))).lists).toEqual({ [id!]: ["c"] })
  })
  test("a checkbox is a style of the cell and goes away with none", () => {
    const wb = run(book({ A1: true }), { op: "cell_type", range: "A1", type: "checkbox" })
    expect(Object.values(first(wb).cells)[0]).toEqual({ v: true, s: "k=check" })
    expect(Object.values(first(run(wb, { op: "cell_type", range: "A1", type: "none" })).cells)[0]).toEqual({ v: true })
  })
  test("a list without options is refused", () => expect(() => run(book(), { op: "cell_type", range: "A1", type: "list" })).toThrow("options"))
})

describe("rules", () => {
  const rule = (range: string, when: (typeof RULE_TESTS)[number], more: object): SheetOp => ({ op: "add_rule", range, when, ...more }) as SheetOp
  test("the contract offers exactly the filter's conditions", () => {
    const all: string[] = Object.values(CONDITIONS).flatMap((defs) => defs.map((def) => def.op))
    expect<string[]>([...RULE_TESTS].sort()).toEqual([...new Set(all)].sort())
  })
  test("a rule paints what passes, over the cell's own style, and the first rule wins", () => {
    const wb = run(book({ A1: 5, A2: 50, A3: "text" }), { op: "format", range: "A1:A3", italic: true }, rule("A1:A3", "gt", { a: 10, fillColor: "red" }), rule("A1:A3", "gt", { a: 1, fillColor: "blue", bold: true }))
    expect([look(wb, 0, 0), look(wb, 1, 0), look(wb, 2, 0)]).toEqual([{ i: true, b: true, fc: "blue" }, { i: true, b: true, fc: "red" }, { i: true }])
  })
  test("dates, text and blanks", () => {
    const wb = run(book({ A1: 46_143, A2: "Late" }), rule("A1:B2", "before", { a: "2026-06-01", bold: true }), rule("A1:B2", "contains", { a: "late", strike: true }), rule("B1:B2", "empty", { fillColor: "gray" }))
    expect([look(wb, 0, 0).b, look(wb, 1, 0).x, look(wb, 0, 1).fc]).toEqual([true, true, "gray"])
  })
  test("the area follows inserts, moves and deletes, and goes with its last cell", () => {
    const wb = run(book({ A1: 1, A2: 1, A3: 1, A4: 1 }), rule("A2:A3", "eq", { a: 1, bold: true }))
    const bold = (next: Workbook) => [0, 1, 2, 3, 4].filter((r) => look(next, r, 0).b)
    expect(bold(run(wb, { op: "insert_rows", tab: name, at: 1, count: 1 }))).toEqual([2, 3])
    expect(bold(run(wb, move("rows", 3, 1, 1)))).toEqual([2])
    expect(bold(run(wb, { op: "delete_rows", tab: name, at: 2, count: 1 }))).toEqual([1])
    expect(first(run(wb, { op: "delete_rows", tab: name, at: 2, count: 2 })).rules).toEqual({})
  })
  test("a rule needs its operands and a look; a gone rule is an error", () => {
    expect(() => run(book(), rule("A1", "between", { a: 1, bold: true }))).toThrow("a and b")
    expect(() => run(book(), rule("A1", "gt", { a: "many", bold: true }))).toThrow("numbers")
    expect(() => run(book(), rule("A1", "empty", {}))).toThrow("colour")
    expect(() => run(book(), { op: "delete_rule", tab: name, rule: "nope" })).toThrow("unknown rule")
  })
})

describe("in the live doc", () => {
  const peers = (wb: Workbook) => {
    const [a, b] = [new Y.Doc(), new Y.Doc()]
    writeWorkbook(a, wb)
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    return [a, b] as const
  }
  const join = (a: Y.Doc, b: Y.Doc) => {
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    expect(readWorkbook(a)).toEqual(readWorkbook(b))
    return first(readWorkbook(a))
  }
  test("every layout map round-trips, and one left empty clears what was there", () => {
    const wb = run(book({ A1: 1 }), { op: "hide", tab: name, axis: "rows", at: 2, count: 1 }, { op: "resize", tab: name, axis: "rows", at: 1, count: 1, size: 50 }, { op: "cell_type", range: "A1", type: "list", options: ["a"] }, { op: "add_rule", range: "A1", when: "empty", bold: true })
    const [doc] = peers(wb)
    expect(readWorkbook(doc)).toEqual(wb)
    writeWorkbook(doc, run(readWorkbook(doc), { op: "unhide", tab: name, axis: "rows", at: 2, count: 1 }))
    expect(first(readWorkbook(doc)).hiddenRows).toBeUndefined()
    expect(first(readWorkbook(doc)).heights).toBeDefined()
  })
  test("a move keeps the row someone else inserts meanwhile, and two moves of one row leave it once", () => {
    const wb = book({ A1: 1, A2: 2, A3: 3, A4: 4 })
    const [a, b] = peers(wb)
    writeWorkbook(a, run(wb, move("rows", 1, 1, 4)))
    writeWorkbook(b, run(wb, { op: "insert_rows", tab: name, at: 3, count: 1 }))
    expect(join(a, b).rows).toHaveLength(first(wb).rows.length + 1)
    const now = readWorkbook(a)
    writeWorkbook(a, run(now, move("rows", 1, 1, 5)))
    writeWorkbook(b, run(now, move("rows", 1, 1, 3)))
    const { rows } = join(a, b)
    expect(new Set(rows).size).toBe(rows.length)
    expect(rows).toHaveLength(first(now).rows.length)
  })
})
