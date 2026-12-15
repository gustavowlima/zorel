import { describe, expect, test } from "bun:test"
import { Engine } from "./formula/engine.ts"
import { book, NOW } from "./test-helpers.ts"
import {
  columnKind, compareValues, CONDITIONS, distinctValues, duplicateRows, EMPTY_FILTER, EMPTY_VIEW, filterCount, passes, readerOf, valueKey, visibleRows, type Condition, type FilterKind, type SheetView
} from "./view.ts"

const sheet = (data: Record<string, string | number | boolean | null>) => {
  const wb = book(data)
  const tab = wb.tabs[wb.tabOrder[0]!]!
  return { tab, read: readerOf(new Engine(wb, { now: NOW }), tab) }
}
const colA = (tab: { cols: string[] }) => tab.cols[0]!
const names = { A1: "Name", A2: "Bia", A3: "ana", A4: "Caio", A5: "Ana", A6: "Bia", A7: null }
const item = (value: string | number | null, text = String(value ?? "")) => ({ value, text })

describe("value keys and ordering", () => {
  test.each([
    [null, ""], ["", ""], [3, "n3"], [true, "btrue"], ["x", "sx"], [{ error: "#N/A" as const }, "e#N/A"]
  ])("valueKey(%p) is %p", (v, key) => expect(valueKey(v)).toBe(key))
  test("numbers sort numerically and before text; text is natural and ignores case and accents", () => {
    const sorted = [10, "b10", 9, "B2", "á", true].sort(compareValues)
    expect(sorted).toEqual([9, 10, true, "á", "B2", "b10"])
  })
})

describe("conditions by kind", () => {
  const cases: Array<[FilterKind, Condition, ReturnType<typeof item>, boolean]> = [
    ["text", { op: "contains", a: "an" }, item("Banana"), true],
    ["text", { op: "contains", a: "AN" }, item("Cake"), false],
    ["text", { op: "notContains", a: "an" }, item("Cake"), true],
    ["text", { op: "equals", a: "cake" }, item("Cake"), true],
    ["text", { op: "begins", a: "ca" }, item("Cake"), true],
    ["text", { op: "ends", a: "ke" }, item("Cake"), true],
    ["text", { op: "empty" }, item(null), true],
    ["text", { op: "empty" }, item("x"), false],
    ["text", { op: "notEmpty" }, item("x"), true],
    ["number", { op: "eq", a: "5" }, item(5), true],
    ["number", { op: "neq", a: "5" }, item(5), false],
    ["number", { op: "gt", a: "5" }, item(6), true],
    ["number", { op: "gte", a: "5" }, item(5), true],
    ["number", { op: "lt", a: "5" }, item(5), false],
    ["number", { op: "lte", a: "5" }, item(5), true],
    ["number", { op: "between", a: "2", b: "4" }, item(3), true],
    ["number", { op: "between", a: "4", b: "2" }, item(3), true],
    ["number", { op: "between", a: "2", b: "4" }, item(5), false],
    ["number", { op: "gt", a: "5" }, item(null), false],
    ["number", { op: "gt", a: "" }, item(1), true], // incomplete: lets everything through
    ["number", { op: "gt", a: "abc" }, item(1), true],
    ["date", { op: "before", a: "2026-01-02" }, item(46023), true], // 2026-01-01
    ["date", { op: "after", a: "2026-01-01" }, item(46023), false],
    ["date", { op: "between", a: "2025-12-31", b: "2026-01-02" }, item(46023), true],
    ["date", { op: "empty" }, item(null), true],
    ["text", { op: "gt", a: "5" }, item("x"), true] // an op the kind lacks is ignored
  ]
  test.each(cases)("%s %j on %j is %p", (kind, cond, it, expected) => expect(passes(cond, it, kind, "en")).toBe(expected))
  test("a pt-BR number operand reads the decimal comma", () => expect(passes({ op: "gt", a: "1,5" }, item(2), "number", "pt-BR")).toBe(true))
  test("every condition of every kind has a test (table contract)", () => {
    for (const kind of Object.keys(CONDITIONS) as FilterKind[])
      for (const def of CONDITIONS[kind]) expect(() => passes({ op: def.op, a: "1", b: "2" }, item(1), kind, "en")).not.toThrow()
  })
})

describe("distinct values and duplicates", () => {
  test("counts by value, sorted, blanks last; the header row can be left out", () => {
    const { tab, read } = sheet(names)
    const all = distinctValues(tab, colA(tab), read, "en", 1).filter((d) => d.count > 0)
    expect(all.map((d) => [d.label, d.count])).toEqual([["ana", 1], ["Ana", 1], ["Bia", 2], ["Caio", 1], ["", tab.rows.length - 7 + 1]])
  })
  test("duplicate rows counts the rows of values that repeat, never blanks", () => {
    const { tab, read } = sheet(names)
    expect(duplicateRows(distinctValues(tab, colA(tab), read, "en", 1))).toBe(2)
  })
})

describe("column kind", () => {
  test("number when most filled cells are numbers, else text", () => {
    const numbers = sheet({ A1: 1, A2: 2, A3: "x" })
    expect(columnKind(numbers.tab, colA(numbers.tab), numbers.read)).toBe("number")
    const words = sheet({ A1: 1, A2: "x", A3: "y" })
    expect(columnKind(words.tab, colA(words.tab), words.read)).toBe("text")
  })
})

describe("visibleRows", () => {
  const view = (patch: Partial<SheetView>, colId: string): SheetView => ({ ...EMPTY_VIEW, ...patch, filters: { [colId]: EMPTY_FILTER, ...(patch.filters ?? {}) } })
  test("an empty view changes nothing (null)", () => {
    const { tab, read } = sheet(names)
    expect(visibleRows(tab, read, EMPTY_VIEW, "en")).toBeNull()
    expect(visibleRows(tab, read, view({}, colA(tab)), "en")).toBeNull()
  })
  test("unchecked values hide their rows and the frozen header stays", () => {
    const { tab, read } = sheet(names)
    const a = colA(tab)
    const rows = visibleRows(tab, read, view({ filters: { [a]: { ...EMPTY_FILTER, hidden: ["sBia"] } } }, a), "en", 1)!
    expect(rows.slice(0, 4)).toEqual([0, 2, 3, 4])
    expect(rows).not.toContain(1)
    expect(rows).not.toContain(5)
  })
  test("conditions combine with AND", () => {
    const { tab, read } = sheet({ A1: "Ana", A2: "Anabel", A3: "Bia", A4: "Anna" })
    const a = colA(tab)
    const f = { ...EMPTY_FILTER, conditions: [{ op: "begins", a: "an" }, { op: "ends", a: "l" }] }
    expect(visibleRows(tab, read, view({ filters: { [a]: f } }, a), "en")).toEqual([1])
  })
  test("duplicates keeps only repeated non-blank values", () => {
    const { tab, read } = sheet(names)
    const a = colA(tab)
    expect(visibleRows(tab, read, view({ filters: { [a]: { ...EMPTY_FILTER, duplicates: true } } }, a), "en", 1)).toEqual([0, 1, 5])
  })
  test("filters across columns are ANDed and formulas filter on their result", () => {
    const { tab, read } = sheet({ A1: 1, A2: 2, A3: 3, B1: "=A1*10", B2: "=A2*10", B3: "=A3*10" })
    const b = tab.cols[1]!
    const f = { ...EMPTY_FILTER, conditions: [{ op: "gte", a: "20" }] }
    expect(visibleRows(tab, read, view({ filters: { [b]: f } }, b), "en")).toEqual([1, 2])
    expect(visibleRows(tab, read, { filters: { [b]: f, [colA(tab)]: { ...EMPTY_FILTER, hidden: ["n2"] } }, sort: null }, "en")).toEqual([2])
  })
  test("sort: numbers numerically, blanks last both ways, stable, frozen rows stay on top", () => {
    const { tab, read } = sheet({ A1: "head", A2: 10, A3: 9, A4: null, A5: 10, A6: 100 })
    const a = colA(tab)
    const asc = visibleRows(tab, read, { filters: {}, sort: { col: a, order: "asc" } }, "en", 1)!
    expect(asc.slice(0, 6)).toEqual([0, 2, 1, 4, 5, 3])
    const desc = visibleRows(tab, read, { filters: {}, sort: { col: a, order: "desc" } }, "en", 1)!
    expect(desc.slice(0, 6)).toEqual([0, 5, 1, 4, 2, 3])
  })
  test("a filter on a column that is gone is ignored", () => {
    const { tab, read } = sheet(names)
    expect(visibleRows(tab, read, { filters: { gone: { ...EMPTY_FILTER, hidden: ["sBia"] } }, sort: null }, "en")).toBeNull()
  })
  test("filterCount counts the columns with something on", () => {
    expect(filterCount({ filters: { a: EMPTY_FILTER, b: { ...EMPTY_FILTER, duplicates: true } }, sort: null })).toBe(1)
  })
})
