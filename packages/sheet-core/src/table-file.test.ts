import { expect, test } from "bun:test"
import { ruleStyler } from "./rules"
import { sheetPreview } from "./preview"
import { convertTable, workbookOfFile } from "./table-file"
import { cellKey } from "./types"

const table = {
  format: "zorel-table", version: 1,
  fields: [
    { id: "name", name: "Supplier", type: "text" },
    { id: "st:1", name: "Status", type: "select", options: [{ id: "o1", label: "Active", color: "green" }, { id: "o2", label: "Paused", color: "gray" }] },
    { id: "due", name: "Due", type: "date", width: 200 },
    { id: "paid", name: "Paid", type: "checkbox" },
    { id: "sum", name: "Total", type: "number" }
  ],
  views: [{ id: "v", name: "Table", filter: [], sort: [], hidden: ["sum"], order: ["name", "paid"], widths: { name: 320 } }],
  records: [
    { id: "r1", createdAt: 1, createdBy: "person:a", cells: { name: "=Acme", "st:1": "o1", due: "2026-12-31", paid: true, sum: 12.5 } },
    { id: "head", createdAt: 1, createdBy: "person:a", cells: { name: "Bolt", due: "soon" } }
  ]
}
const file = JSON.stringify(table)

test("a table reads as a sheet: header, order, values with their types, lists with their colours, widths and hidden columns", () => {
  const { workbook, at } = convertTable(table)!
  const tab = workbook.tabs[workbook.tabOrder[0]!]!
  const cell = (record: string, field: string) => { const a = at(record, field)!; return tab.cells[cellKey(a.row, a.col)] }
  expect(tab.cols.slice(0, 2).map((c) => tab.cells[cellKey(tab.rows[0]!, c)]?.v)).toEqual(["Supplier", "Paid"])
  expect(tab.freeze).toEqual({ rows: 1, cols: 0 })
  expect([tab.rows.length, tab.cols.length]).toEqual([100, 26])
  expect(new Set(tab.rows).size).toBe(100)
  expect(cell("r1", "name")).toEqual({ v: "=Acme" }) // text, never a formula
  expect(cell("r1", "due")).toEqual({ v: 46387, s: "f=date" })
  expect(cell("head", "due")).toEqual({ v: "soon", s: "f=date" })
  expect([cell("r1", "paid"), cell("head", "paid")]).toEqual([{ v: true, s: "k=check" }, { v: false, s: "k=check" }])
  expect(cell("r1", "sum")).toEqual({ v: 12.5 })
  const status = at("r1", "st:1")!
  expect(cell("r1", "st:1")).toEqual({ v: "Active", s: `k=list:${status.col}` })
  expect(cell("head", "st:1")).toEqual({ s: `k=list:${status.col}` })
  expect(tab.lists).toEqual({ [status.col]: ["Active", "Paused"] })
  expect(ruleStyler(tab, "en")!(1, tab.cols.indexOf(status.col), undefined, "Active")).toBe("fc=green")
  expect([tab.widths?.name, tab.widths?.due]).toEqual([320, 200])
  expect(tab.hiddenCols).toEqual({ sum: true })
  expect(at("gone")).toBeNull()
})

test("ids are the table's, so the same record keeps its row in another version", () => {
  const later = { ...table, records: [{ id: "r0", cells: {} }, ...table.records] }
  expect(convertTable(later)!.at("r1", "due")).toEqual(convertTable(table)!.at("r1", "due"))
})

test("a saved version of either format opens; anything else is refused", () => {
  expect(workbookOfFile(file)?.tabOrder).toHaveLength(1)
  expect(sheetPreview(file)?.rows).toEqual([["Supplier", "Paid", "Status", "Due", "Total"], ["=Acme", "✓", "Active", "2026-12-31", "12.5"], ["Bolt", "", "", "soon", ""]])
  expect(workbookOfFile('{"format":"zorel-sheet","version":2,"workbook":{}}')).toBeNull()
  expect(workbookOfFile("nope")).toBeNull()
  expect(convertTable({ fields: [] })).toBeNull()
})
