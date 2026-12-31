import { describe, expect, test } from "bun:test"
import type { SheetOp } from "@zorel/contracts/sheet"
import { Engine } from "./formula/engine"
import { applyOps } from "./ops"
import { at, book, calc, NOW, seqIds } from "./test-helpers"
import { err, LIMITS, SheetError } from "./types"
import { cellKey } from "./types"
import { createWorkbook, toCanonical, toDisplay } from "./workbook"

const ctx = (wb: ReturnType<typeof book>, locale: "en" | "pt-BR" = "en") => ({ wb, tabId: wb.tabOrder[0]!, locale })

describe("references are ids", () => {
  test("inserting a row above keeps the formula and its value", () => {
    const wb = book({ A1: 5, A2: 6, A3: "=A1+A2" })
    const after = applyOps(wb, [{ op: "insert_rows", tab: "Sheet1", at: 1, count: 2 }], { idGen: seqIds() }).workbook
    expect(at(after, "A5")).toBe(11)
    expect(toDisplay(after.tabs[after.tabOrder[0]!]!.cells[cellKey(after.tabs[after.tabOrder[0]!]!.rows[4]!, after.tabs[after.tabOrder[0]!]!.cols[0]!)]!.f!, ctx(after))).toBe("A3+A4")
  })
  test("inserting a row inside a range grows the range", () => {
    const wb = book({ A1: 1, A2: 2, A3: 3, B1: "=SUM(A1:A3)" })
    const after = applyOps(wb, [{ op: "insert_rows", tab: "Sheet1", at: 2, count: 1 }, { op: "set", range: "A2", value: 100 }]).workbook
    expect(at(after, "B1")).toBe(106)
  })
  test("inserting a column left of a reference keeps it", () => {
    const wb = book({ B1: 7, C1: "=B1*2" })
    const after = applyOps(wb, [{ op: "insert_cols", tab: "Sheet1", at: 1, count: 1 }]).workbook
    expect(at(after, "D1")).toBe(14)
  })
  test("deleting a referenced row gives #REF!", () => {
    const wb = book({ A1: 1, A2: "=A1*2" })
    expect(at(applyOps(wb, [{ op: "delete_rows", tab: "Sheet1", at: 1, count: 1 }]).workbook, "A1")).toEqual(err("#REF!"))
  })
  test("deleting a column inside a range gives #REF! only when an end goes", () => {
    const wb = book({ A1: 1, B1: 2, C1: 3, D1: "=SUM(A1:C1)" })
    expect(at(applyOps(wb, [{ op: "delete_cols", tab: "Sheet1", at: 2, count: 1 }]).workbook, "C1")).toBe(4)
    expect(at(applyOps(wb, [{ op: "delete_cols", tab: "Sheet1", at: 3, count: 1 }]).workbook, "C1")).toEqual(err("#REF!"))
  })
  test("a reference past the sheet is #REF! at entry", () => {
    expect(calc("A99999")).toEqual(err("#REF!"))
  })
  test("tabs: cross-tab refs survive a rename and break on delete", () => {
    const wb = applyOps(book({ A1: 4 }), [{ op: "add_tab", name: "Data" }, { op: "set", range: "Data!A1", value: 10 }, { op: "set", range: "B1", value: "=Data!A1+A1" }]).workbook
    expect(at(wb, "B1")).toBe(14)
    const renamed = applyOps(wb, [{ op: "rename_tab", tab: "Data", name: "Numbers" }]).workbook
    expect(at(renamed, "B1")).toBe(14)
    expect(toDisplay(renamed.tabs[renamed.tabOrder[0]!]!.cells[cellKey(renamed.tabs[renamed.tabOrder[0]!]!.rows[0]!, renamed.tabs[renamed.tabOrder[0]!]!.cols[1]!)]!.f!, ctx(renamed))).toBe("Numbers!A1+A1")
    expect(at(applyOps(wb, [{ op: "delete_tab", tab: "Data" }]).workbook, "B1")).toEqual(err("#REF!"))
  })
  test("a range on another tab reads that tab, both ends", () => {
    const wb = applyOps(book({ A1: 4 }), [{ op: "add_tab", name: "Data" }, { op: "set", range: "Data!A1:B2", value: 10 }, { op: "set", range: "B1", value: "=SUM(Data!A1:B2)" }]).workbook
    expect(at(wb, "B1")).toBe(40)
    const f = wb.tabs[wb.tabOrder[0]!]!.cells[cellKey(wb.tabs[wb.tabOrder[0]!]!.rows[0]!, wb.tabs[wb.tabOrder[0]!]!.cols[1]!)]!.f!
    expect(toDisplay(f, ctx(wb))).toBe("SUM(Data!A1:B2)")
  })
})

describe("evaluation", () => {
  test("cycles give #REF!", () => {
    const wb = book({ A1: "=A2", A2: "=A1", A3: "=A3" })
    expect(at(wb, "A1")).toEqual(err("#REF!"))
    expect(at(wb, "A3")).toEqual(err("#REF!"))
  })
  test("errors propagate and blanks are zero", () => {
    expect(calc("A1+1", { A1: "=1/0" })).toEqual(err("#DIV/0!"))
    expect(calc("E5+1")).toBe(1)
    expect(calc("E5")).toBe(0)
  })
  test("a bad stored formula is #NAME?, not a crash", () => {
    const wb = book()
    const tab = wb.tabs[wb.tabOrder[0]!]!
    tab.cells[cellKey(tab.rows[0]!, tab.cols[0]!)] = { f: "SUM((" }
    expect(at(wb, "A1")).toEqual(err("#NAME?"))
  })
  test("no eval: code-like text is only a name or a string", () => {
    expect(calc("constructor")).toEqual(err("#NAME?"))
    expect(calc("\"process.exit(1)\"")).toBe("process.exit(1)")
  })
  test("a long dependency chain evaluates from the bottom without overflowing", () => {
    const data: Record<string, string | number> = { A1: 1 }
    const wb = book(data)
    const tab = wb.tabs[wb.tabOrder[0]!]!
    // 29 rows is the test book; grow it to a chain of LIMITS.chainDepth - 100 rows
    const n = LIMITS.chainDepth - 100
    for (let i = 0; i < n; i++) tab.rows.push(`x${i}`)
    const col = tab.cols[1]!
    tab.cells[cellKey(tab.rows[0]!, col)] = { v: 1 }
    for (let r = 1; r < tab.rows.length; r++) tab.cells[cellKey(tab.rows[r]!, col)] = { f: `{${tab.rows[r - 1]},${col}}+1` }
    const last = tab.rows.length - 1
    expect(new Engine(wb).value(tab.id, tab.rows[last]!, col)).toBe(tab.rows.length)
  })
  test("a chain deeper than the cap is #CALC!", () => {
    const wb = book()
    const tab = wb.tabs[wb.tabOrder[0]!]!
    const col = tab.cols[1]!
    for (let i = 0; i < LIMITS.chainDepth + 500; i++) tab.rows.push(`x${i}`)
    tab.cells[cellKey(tab.rows[0]!, col)] = { v: 1 }
    for (let r = 1; r < tab.rows.length; r++) tab.cells[cellKey(tab.rows[r]!, col)] = { f: `{${tab.rows[r - 1]},${col}}+1` }
    expect(new Engine(wb).value(tab.id, tab.rows[tab.rows.length - 1]!, col)).toEqual(err("#CALC!"))
  })
})

describe("caps on untrusted input", () => {
  const set = (value: string): SheetOp[] => [{ op: "set", range: "A1", value }]
  test("formula length", () => expect(() => applyOps(book(), set("=" + "1+".repeat(5000) + "1"))).toThrow(SheetError))
  test("formula depth", () => expect(() => applyOps(book(), set("=" + "(".repeat(100) + "1" + ")".repeat(100)))).toThrow(SheetError))
  test("syntax errors are SheetError with a message, never a stack to show", () => {
    for (const bad of ["=SUM(", "=1+", "=)", "=\"open", "=A1:", "=#NOPE", "=1 2", "='x'!"]) {
      expect(() => applyOps(book(), set(bad))).toThrow(SheetError)
    }
  })
  test("size limits", () => {
    expect(() => applyOps(book(), [{ op: "set", range: `A${LIMITS.rows + 1}`, value: 1 }])).toThrow(SheetError)
    expect(() => applyOps(book(), [{ op: "set", range: "A1:A2", value: 1 }, { op: "set", range: "ZZZ1", value: 1 }])).toThrow(SheetError)
  })
  test("the step budget stops a runaway evaluation", () => {
    const wb = book()
    const tab = wb.tabs[wb.tabOrder[0]!]!
    // 110 ranges of 20,000 cells: 2.2M steps in one top-level read
    for (let i = 0; i < 20_000; i++) tab.rows.push(`y${i}`)
    const refs = Array.from({ length: 110 }, () => `SUM({${tab.rows[0]},${tab.cols[0]}}:{${tab.rows[20_000]},${tab.cols[0]}})`).join("+")
    tab.cells[cellKey(tab.rows[0]!, tab.cols[1]!)] = { f: refs }
    expect(new Engine(wb).value(tab.id, tab.rows[0]!, tab.cols[1]!)).toEqual(err("#CALC!"))
  })
})

describe("recompute", () => {
  test("touch invalidates dependents, including through ranges", () => {
    const wb = book({ A1: 1, A2: 2, B1: "=SUM(A1:A2)", C1: "=B1*10", D1: "=A1+0" })
    const tab = wb.tabs[wb.tabOrder[0]!]!
    const e = new Engine(wb)
    const [r1, c1, c2, c3, c4] = [tab.rows[0]!, tab.cols[0]!, tab.cols[1]!, tab.cols[2]!, tab.cols[3]!]
    expect([e.value(tab.id, r1, c2), e.value(tab.id, r1, c3), e.value(tab.id, r1, c4)]).toEqual([3, 30, 1])
    tab.cells[cellKey(tab.rows[1]!, c1)] = { v: 9 }
    e.touch(tab.id, tab.rows[1]!, c1)
    expect([e.value(tab.id, r1, c2), e.value(tab.id, r1, c3), e.value(tab.id, r1, c4)]).toEqual([10, 100, 1])
  })
  test("1,000 rows compute and recompute to the right values", () => {
    const wb = createWorkbook({ rows: 1000, cols: 5, idGen: seqIds() })
    const tab = wb.tabs[wb.tabOrder[0]!]!
    const [a, b, c] = [tab.cols[0]!, tab.cols[1]!, tab.cols[2]!]
    for (let r = 0; r < 1000; r++) {
      const id = tab.rows[r]!
      tab.cells[cellKey(id, a)] = { v: r + 1 }
      tab.cells[cellKey(id, b)] = { f: toCanonical(`=A${r + 1}*2`, ctx(wb)) }
      tab.cells[cellKey(id, c)] = { f: toCanonical(r === 0 ? "=B1" : `=C${r}+B${r + 1}`, ctx(wb)) }
    }
    tab.cells[cellKey(tab.rows[0]!, tab.cols[3]!)] = { f: toCanonical("=SUM(C1:C1000)+SUMIF(A1:A1000,\">500\",B1:B1000)", ctx(wb)) }
    const e = new Engine(wb, { now: NOW })
    expect(typeof e.value(tab.id, tab.rows[0]!, tab.cols[3]!)).toBe("number")
    tab.cells[cellKey(tab.rows[0]!, a)] = { v: 100 }
    e.touch(tab.id, tab.rows[0]!, a)
    expect(e.value(tab.id, tab.rows[999]!, c)).toBe(1_001_000 + 198)
  })
})

test("TODAY and NOW are of now for a caller that gives no time (the server's saves and exports)", () => {
  const wb = book({ A1: "=TODAY()", A2: "=NOW()" })
  const tab = wb.tabs[wb.tabOrder[0]!]!
  const today = () => Math.floor(Date.now() / 86_400_000) + 25_569
  const before = today()
  const e = new Engine(wb)
  const [day, now] = [e.value(tab.id, tab.rows[0]!, tab.cols[0]!), e.value(tab.id, tab.rows[1]!, tab.cols[0]!)]
  expect([before, today()]).toContain(day as number) // midnight may pass in between
  expect(Math.floor(now as number)).toBe(day as number) // one moment for the whole engine
})
