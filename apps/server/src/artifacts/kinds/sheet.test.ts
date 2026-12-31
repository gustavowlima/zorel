import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import * as Y from "yjs"
import { kindAdapterContract } from "./kind-adapter.contract"
import { asWorkbook } from "../sheet-routes"
import { importedSheet, renderRange, sheetAdapter, snapshotBytes, tabsOutline, workbookOfSnapshot } from "./sheet"
import { readWorkbook, versionOf, writeWorkbook } from "@zorel/sheet-core/yjs"

kindAdapterContract(sheetAdapter, {
  valid: [
    { op: "set", range: "A1:A3", value: 2 },
    { op: "set", range: "B1", value: "=SUM(A1:A3)" }
  ],
  invalid: [{ op: "set", range: "A1", value: 1 }, { op: "rename_tab", tab: "Nope", name: "x" }]
})

const who = { type: "agent", id: "a1" } as const
const open = () => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, sheetAdapter.empty())
  return doc
}
const apply = (doc: Y.Doc, ops: Parameters<typeof sheetAdapter.apply>[1]) => Effect.runSync(sheetAdapter.apply(doc, ops, who))

describe("sheet adapter", () => {
  test("agent ops land in the doc as ids and canonical formulas, and values read back", () => {
    const doc = open()
    const applied = apply(doc, [{ op: "set", range: "A1:A3", value: 2 }, { op: "set", range: "B1", value: "=SUM(A1:A3)" }])
    expect(applied.summary).toContain("2 changes")
    const wb = readWorkbook(doc)
    const tab = wb.tabs[wb.tabOrder[0]!]!
    expect(tab.cells[`${tab.rows[0]}:${tab.cols[1]}`]?.f).toMatch(/^SUM\(/)
    expect(sheetAdapter.outline(doc, { range: "A1:B3" })).toContain("1 | 2 | 6")
  })

  test("agent format ops style cells; the outline tells it compactly and a saved version keeps it", () => {
    const doc = open()
    apply(doc, [{ op: "set", range: "A1:A2", value: 1234.5 }, { op: "format", range: "A1:A2", bold: true, fillColor: "yellow", format: "currency", decimals: 0 }])
    const text = sheetAdapter.outline(doc, { range: "A1:A2" })
    expect(text).toContain("$1,235 {b;fc=yellow}")
    expect(tabsOutline(readWorkbook(doc))).toContain("(2 styled)")
    const back = workbookOfSnapshot(snapshotBytes(readWorkbook(doc)))!
    expect(back.tabs[back.tabOrder[0]!]!.cells[`${back.tabs[back.tabOrder[0]!]!.rows[0]}:${back.tabs[back.tabOrder[0]!]!.cols[0]}`]?.s).toBe("b;fc=yellow;f=currency;d=0")
  })

  test("a formula that ends in an error is listed in the summary", () => {
    const doc = open()
    expect(apply(doc, [{ op: "set", range: "A1", value: "=1/0" }]).summary).toContain("#DIV/0!")
  })

  test("an insert keeps the formula pointing at its cells and a concurrent edit lands on the right cell", () => {
    const a = open()
    apply(a, [{ op: "set", range: "A2", value: 5 }, { op: "set", range: "B1", value: "=A2" }])
    const b = new Y.Doc()
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    apply(a, [{ op: "insert_rows", tab: "Sheet1", at: 1, count: 1 }])
    const wb = readWorkbook(b)
    const tab = wb.tabs[wb.tabOrder[0]!]!
    tab.cells[`${tab.rows[1]}:${tab.cols[0]}`] = { v: 9 } // B edits what it saw as A2
    writeWorkbook(b, wb)
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
    expect(sheetAdapter.outline(a, { range: "A1:B3" })).toContain("3 | 9 | ")
    expect(sheetAdapter.outline(a, { range: "B2" })).toContain("9")
  })

  test("writeWorkbook touches only what changed", () => {
    const doc = open()
    apply(doc, [{ op: "set", range: "A1:C3", value: 1 }])
    const before = versionOf(doc)
    const wb = readWorkbook(doc)
    writeWorkbook(doc, wb)
    expect(versionOf(doc)).toBe(before)
  })

  test("the snapshot round trips the workbook and carries cached values", () => {
    const doc = open()
    apply(doc, [{ op: "set", range: "A1", value: 4 }, { op: "set", range: "A2", value: "=A1*2" }])
    const bytes = sheetAdapter.toSnapshot(doc).bytes
    expect(workbookOfSnapshot(bytes)).toEqual(JSON.parse(new TextDecoder().decode(snapshotBytes(readWorkbook(doc)))).workbook)
    expect(JSON.parse(new TextDecoder().decode(bytes)).values.tabs[0].rows[1][0]).toBe(8)
    expect(workbookOfSnapshot(new TextEncoder().encode("{}"))).toBeNull()
    expect(workbookOfSnapshot(new TextEncoder().encode("not json"))).toBeNull()
  })

  test("a read is capped and says where to continue", () => {
    const doc = open()
    apply(doc, [{ op: "set", range: "A1:A60", value: "some text to fill" }])
    const text = renderRange(readWorkbook(doc), { range: "A1:A60", maxChars: 300 })
    expect(text).toMatch(/call again with offset=\d+/)
    expect(renderRange(readWorkbook(doc), { range: "A1:A60", offset: 58 })).toContain("60 | some text")
  })

  test("formulas are shown on request and the tabs outline lists the tabs", () => {
    const doc = open()
    apply(doc, [{ op: "set", range: "A1", value: 3 }, { op: "set", range: "A2", value: "=A1+1" }, { op: "add_tab", name: "Costs" }])
    expect(renderRange(readWorkbook(doc), { range: "A1:A2", formulas: true })).toContain("4 {=A1+1}")
    const lines = tabsOutline(readWorkbook(doc))
    expect(lines).toContain("- Sheet1:")
    expect(lines).toContain("- Costs: 100 rows x 26 cols, 0 cells, empty")
  })

  test("an unknown tab fails the whole batch with the tabs outline attached", () => {
    const doc = open()
    const failed = Effect.runSync(Effect.flip(sheetAdapter.apply(doc, [{ op: "set", range: "Nope!A1", value: 1 }], who)))
    expect(failed.message).toContain("unknown tab")
    expect(failed.outline).toContain("Sheet1")
  })

  test("an imported csv opens as a new sheet with numbers typed", () => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, importedSheet({ truncatedTabs: false, tabs: [{ name: "Data", rows: [["name", "qty"], ["a", "3"]], truncatedRows: false, truncatedCols: false }] }))
    expect(sheetAdapter.outline(doc, { range: "A1:B2" })).toContain("2 | a | 3")
  })

  test("a csv from an Excel in Portuguese has its decimal commas read as numbers, and codes and dates as text", () => {
    const column = (csv: string) => {
      const wb = asWorkbook(new TextEncoder().encode(csv), "csv")
      const tab = wb.tabs[wb.tabOrder[0]!]!
      return tab.rows.map((r) => tab.cells[`${r}:${tab.cols[1]!}`]?.v).filter((v) => v !== undefined).slice(1)
    }
    const values = ["1.234,56", "-3,50", "0,5", "1234", "007", "007,5", "+55 11 98765-4321", "31/12/2026", "1.234", "12.345.678", "R$ 9,90", "1234567890123,4567"]
    expect(column(`nome;valor\r\n${values.map((v) => `x;${v}\r\n`).join("")}`)).toEqual([1234.56, -3.5, 0.5, 1234, ...values.slice(4)])
    expect(column("nome;valor\nx;1.5\nx;2")).toEqual([1.5, 2]) // no decimal comma in it: read as before
    expect(column('nome,valor\nx,1.5\nx,"1,5"')).toEqual([1.5, "1,5"])
  })
})
