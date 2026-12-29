import { describe, expect, test } from "bun:test"
import { formatOfStyle, formatValue, parseInput } from "./format"
import { applyOps } from "./ops"
import { diffWorkbooks, outline } from "./outline"
import { fromSnapshot, parseCsv, toCsv, toSnapshot } from "./snapshot"
import { at, book, calc, seqIds } from "./test-helpers"
import { cellKey, err, LIMITS, SheetError, type Workbook } from "./types"
import { colLabel, parseA1Range, toCanonical, toDisplay } from "./workbook"

const first = (wb: Workbook) => wb.tabs[wb.tabOrder[0]!]!

describe("ops", () => {
  test("set repeats a formula like the fill handle", () => {
    const wb = applyOps(book({ A1: 1, A2: 2, A3: 3 }), [{ op: "set", range: "B1:B3", value: "=A1*2" }, { op: "set", range: "C1:C3", value: "=$A$1+A1" }]).workbook
    expect([at(wb, "B1"), at(wb, "B2"), at(wb, "B3")]).toEqual([2, 4, 6])
    expect([at(wb, "C1"), at(wb, "C2"), at(wb, "C3")]).toEqual([2, 3, 4])
  })
  test("set repeats a value, types strings like a person would, and grows the sheet", () => {
    const wb = applyOps(book(), [{ op: "set", range: "B2:C3", value: "12.5" }, { op: "set", range: "A40", value: "text" }, { op: "set", range: "A41", value: true }]).workbook
    expect([at(wb, "B2"), at(wb, "C3"), at(wb, "A40"), at(wb, "A41")]).toEqual([12.5, 12.5, "text", true])
    expect(first(wb).rows.length).toBeGreaterThanOrEqual(41)
  })
  test("set null and clear remove cells but keep the format", () => {
    const wb = applyOps(book({ A1: 5 }), [{ op: "format", range: "A1", format: "currency" }, { op: "clear", range: "A1" }]).workbook
    expect(first(wb).cells[cellKey(first(wb).rows[0]!, first(wb).cols[0]!)]).toEqual({ s: "f=currency" })
    expect(Object.keys(applyOps(book({ A1: 5 }), [{ op: "set", range: "A1", value: null }]).workbook.tabs[book().tabOrder[0]!]?.cells ?? {})).toEqual([])
  })
  test("format sets the display format", () => {
    const wb = applyOps(book({ A1: 1234.5 }), [{ op: "format", range: "A1", format: "currency" }]).workbook
    const cell = first(wb).cells[cellKey(first(wb).rows[0]!, first(wb).cols[0]!)]!
    expect(formatValue(1234.5, formatOfStyle(cell.s), "pt-BR")).toBe("R$ 1.234,50")
    expect(formatValue(1234.5, formatOfStyle(cell.s), "en")).toBe("$1,234.50")
    expect(formatValue(0.256, "percent", "pt-BR")).toBe("25,60%")
    expect(formatValue(46_362, "date", "pt-BR")).toBe("06/12/2026")
  })
  test("sort moves rows whole and formulas keep pointing at their own row", () => {
    const wb = applyOps(book({ A1: 3, A2: 1, A3: 2, B1: "=A1*10", B2: "=A2*10", B3: "=A3*10" }), [{ op: "sort", range: "A1:B3", by: 1, order: "asc" }]).workbook
    expect([at(wb, "A1"), at(wb, "A2"), at(wb, "A3")]).toEqual([1, 2, 3])
    expect([at(wb, "B1"), at(wb, "B2"), at(wb, "B3")]).toEqual([10, 20, 30])
    const desc = applyOps(wb, [{ op: "sort", range: "A1:B3", by: 1, order: "desc" }]).workbook
    expect([at(desc, "A1"), at(desc, "B1")]).toEqual([3, 30])
  })
  test("sort keeps blanks last and text after numbers", () => {
    const wb = applyOps(book({ A1: "b", A2: 2, A4: "a", A5: 1 }), [{ op: "sort", range: "A1:A5", by: 1, order: "asc" }]).workbook
    expect([1, 2, 3, 4, 5].map((r) => at(wb, `A${r}`))).toEqual([1, 2, "a", "b", null])
  })
  test("tab ops validate names", () => {
    const wb = book()
    expect(() => applyOps(wb, [{ op: "add_tab", name: "sheet1" }])).toThrow(SheetError)
    expect(() => applyOps(wb, [{ op: "delete_tab", tab: "Sheet1" }])).toThrow(SheetError)
    expect(() => applyOps(wb, [{ op: "rename_tab", tab: "Nope", name: "x" }])).toThrow(SheetError)
    expect(applyOps(wb, [{ op: "add_tab", name: "B" }, { op: "rename_tab", tab: "B", name: "C" }]).workbook.tabOrder.length).toBe(2)
  })
  test("a batch is all or nothing", () => {
    const wb = book({ A1: 1 })
    const before = JSON.stringify(wb)
    expect(() => applyOps(wb, [{ op: "set", range: "A1", value: 99 }, { op: "set", range: "A2", value: "=SUM(" }])).toThrow(SheetError)
    expect(JSON.stringify(wb)).toBe(before)
  })
  test("the result lists formulas that ended in an error", () => {
    const r = applyOps(book(), [{ op: "set", range: "A1", value: "=1/0" }, { op: "set", range: "A2", value: "=B9+1" }, { op: "set", range: "A3", value: "=NOPE(1)" }])
    expect(r.errors).toEqual([{ cell: "Sheet1!A1", error: "#DIV/0!" }, { cell: "Sheet1!A3", error: "#NAME?" }])
  })
  test("limits: tabs, cells", () => {
    const names = Array.from({ length: LIMITS.tabs }, (_, i) => ({ op: "add_tab" as const, name: `T${i}` }))
    expect(() => applyOps(book(), names)).toThrow(SheetError)
    expect(() => applyOps(book(), [{ op: "set", range: "A1:ZZ19999", value: 1 }])).toThrow(SheetError)
  })
})

describe("a1 and display", () => {
  test("column labels and ranges", () => {
    expect([0, 25, 26, 51, 701].map(colLabel)).toEqual(["A", "Z", "AA", "AZ", "ZZ"])
    expect(parseA1Range("B2:D40")).toEqual({ r1: 1, c1: 1, r2: 39, c2: 3 })
    expect(parseA1Range("'My Tab'!D4:B2")).toEqual({ tab: "My Tab", r1: 1, c1: 1, r2: 3, c2: 3 })
    expect(() => parseA1Range("nope")).toThrow(SheetError)
  })
  test("stored formulas are canonical ids; display is A1", () => {
    const wb = book({ A1: 1 })
    const c = toCanonical("=SUM(A1:A3)+1", { wb, tabId: first(wb).id, locale: "en" })
    expect(c).toMatch(/^SUM\(\{\w+,\w+\}:\{\w+,\w+\}\)\+1$/)
    expect(toDisplay(c, { wb, tabId: first(wb).id, locale: "en" })).toBe("SUM(A1:A3)+1")
  })
})

describe("pt-BR layer", () => {
  const data = { A1: 1, A2: 2, A3: 3 }
  test("names with and without accents, ; and the decimal comma", () => {
    expect(calc("SOMA(A1:A3;1,5)", data, "pt-BR")).toBe(7.5)
    expect(calc("MÉDIA(A1:A3)", data, "pt-BR")).toBe(2)
    expect(calc("MEDIA(A1:A3)", data, "pt-BR")).toBe(2)
    expect(calc("SE(A1>0;\"sim\";\"não\")", data, "pt-BR")).toBe("sim")
    expect(calc("SEERRO(1/0;0)", data, "pt-BR")).toBe(0)
    expect(calc("CONT.NÚM(A1:A3)", data, "pt-BR")).toBe(3)
    expect(calc("1,5*2", data, "pt-BR")).toBe(3)
    expect(calc("VERDADEIRO", data, "pt-BR")).toBe(true)
  })
  test("the same text in en is read with , and .", () => {
    expect(calc("SUM(A1:A3,1.5)", data, "en")).toBe(7.5)
  })
  test("display writes pt-BR names, ; and the comma; errors in pt-BR", () => {
    const wb = book(data)
    const c = toCanonical("=IF(A1>0,SUM(A1:A3,1.5),\"x\")", { wb, tabId: first(wb).id, locale: "en" })
    expect(toDisplay(c, { wb, tabId: first(wb).id, locale: "pt-BR" })).toBe("SE(A1>0;SOMA(A1:A3;1,5);\"x\")")
    expect(formatValue(err("#VALUE!"), "general", "pt-BR")).toBe("#VALOR!")
    expect(calc("#N/D", {}, "pt-BR")).toEqual(err("#N/A"))
  })
  test("typed input", () => {
    expect(parseInput("1.234,5", "pt-BR")).toEqual({ value: 1234.5 })
    expect(parseInput("1,5", "pt-BR")).toEqual({ value: 1.5 })
    expect(parseInput("1.5", "en")).toEqual({ value: 1.5 })
    expect(parseInput("1.5", "pt-BR")).toEqual({ value: "1.5" })
    expect(parseInput("verdadeiro", "pt-BR")).toEqual({ value: true })
    expect(parseInput("=A1+1", "pt-BR")).toEqual({ formula: "=A1+1" })
    expect(parseInput("  ", "en")).toEqual({ value: null })
    expect(parseInput("007a", "en")).toEqual({ value: "007a" })
  })
})

describe("snapshots, csv, outline and diff", () => {
  test("snapshot round trip carries cached values", () => {
    const wb = book({ A1: 2, A2: "=A1*3", A3: "=1/0", B1: "hi" })
    const snap = toSnapshot(wb)
    expect(snap.tabs[0]!.rows.slice(0, 3)).toEqual([[2, "hi"], [6, null], ["#DIV/0!", null]])
    const back = fromSnapshot(snap, { idGen: seqIds() })
    expect(at(back, "A2")).toBe(6)
    expect(at(back, "B1")).toBe("hi")
  })
  test("snapshot limits", () => {
    expect(() => fromSnapshot({ tabs: [] })).toThrow(SheetError)
    expect(() => fromSnapshot({ tabs: [{ name: "x", rows: [Array.from({ length: LIMITS.cols + 1 }, () => 1)] }] })).toThrow(SheetError)
  })
  test("csv in and out", () => {
    expect(parseCsv('a,b\n1,"x, ""y"""\n,3.5\r\n')).toEqual([["a", "b"], [1, 'x, "y"'], [null, 3.5]])
    expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], [1, 2]])
    expect(parseCsv('"1",2')).toEqual([["1", 2]])
    expect(toCsv([["a", 'b"c'], [1, null]])).toBe('a,"b""c"\r\n1,')
    expect(parseCsv(toCsv([["a,b", 1], ["x\ny", null]]))).toEqual([["a,b", 1], ["x\ny", null]])
  })
  test("a csv formula-looking cell stays text", () => {
    const wb = fromSnapshot({ tabs: [{ name: "x", rows: parseCsv("=1+1,2").map((r) => r) }] })
    expect(at(wb, "A1")).toBe("=1+1")
  })
  test("outline", () => {
    const wb = book({ A1: "Name", B1: "Qty", A2: "x", B2: 3 })
    expect(outline(wb)[0]).toMatchObject({ name: "Sheet1", used: "A1:B2", header: ["Name", "Qty"], cells: 4 })
  })
  test("diff by ids: an inserted row is not a change to the cells below", () => {
    const a = book({ A1: 1, A2: 2 })
    const b = applyOps(a, [{ op: "insert_rows", tab: "Sheet1", at: 1, count: 1 }, { op: "set", range: "B3", value: 5 }, { op: "add_tab", name: "New" }]).workbook
    const d = diffWorkbooks(a, b)
    expect(d.tabsAdded).toEqual(["New"])
    expect(d.changes).toEqual([{ tab: "Sheet1", a1: "B3", after: { v: 5 } }])
  })
})

test("parseInput: a leading apostrophe forces text", () => {
  expect(parseInput("'05", "pt-BR")).toEqual({ value: "05" })
  expect(parseInput("'=1+1", "en")).toEqual({ value: "=1+1" })
})

test("csv: a text cell that Excel would run as a formula gets a leading quote; numbers stay", () => {
  expect(toCsv([["=1+1", "+55 11 99999", "-x", "@SUM(A1)", "\tx", "\rx"]])).toBe("'=1+1,'+55 11 99999,'-x,'@SUM(A1),'\tx,\"'\rx\"")
  expect(toCsv([[-5, "-5", "+5", "-1.5e3", "a=b"]])).toBe("-5,-5,+5,-1.5e3,a=b")
})
