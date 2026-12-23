import { expect, test } from "bun:test"
import { applyOps, cellKey, createWorkbook, Engine, type Workbook } from "@zorel/sheet-core"
import ExcelJS from "exceljs"
import * as XLSX from "xlsx"
import { exportCsv, exportXlsx, importXlsx } from "./sheet-files"

type Ops = Parameters<typeof applyOps>[1]
const book = (ops: Ops, name = "Dados") => applyOps(createWorkbook({ name }), ops).workbook
const tabOf = (wb: Workbook, i = 0) => wb.tabs[wb.tabOrder[i]!]!
const cell = (wb: Workbook, r: number, c: number, i = 0) => tabOf(wb, i).cells[cellKey(tabOf(wb, i).rows[r]!, tabOf(wb, i).cols[c]!)]
const value = (wb: Workbook, r: number, c: number, i = 0) => new Engine(wb).value(tabOf(wb, i).id, tabOf(wb, i).rows[r]!, tabOf(wb, i).cols[c]!)
const file = (sheets: Record<string, XLSX.WorkSheet>, props?: XLSX.WorkBook["Workbook"]) => {
  const out = XLSX.utils.book_new()
  for (const [name, sheet] of Object.entries(sheets)) XLSX.utils.book_append_sheet(out, sheet, name)
  if (props) out.Workbook = props
  return new Uint8Array(XLSX.write(out, { type: "array", bookType: "xlsx" }) as ArrayBuffer)
}

test("csv is the values of one tab: plain numbers, ISO dates, computed formulas, quotes", () => {
  const wb = book([
    { op: "set", range: "A1", value: 'a "b", c' }, { op: "set", range: "B1", value: 1234.5 }, { op: "format", range: "B1", format: "currency" }, { op: "set", range: "C1", value: "=B1*2" },
    { op: "set", range: "A3", value: 46_143 }, { op: "format", range: "A3", format: "date" }, { op: "set", range: "B3", value: true }, { op: "add_tab", name: "Outra" }, { op: "set", range: "Outra!A1", value: "x" }
  ])
  expect(exportCsv(wb)).toBe('\uFEFF"a ""b"", c",1234.5,2469\r\n,,\r\n2026-05-01,TRUE,')
  expect(exportCsv(wb, "Outra")).toBe("\uFEFFx")
  expect(exportCsv(createWorkbook())).toBe("\uFEFF")
})

test("xlsx and back: values, formulas across tabs, number formats, sizes and hidden rows survive", async () => {
  const wb = book([
    { op: "set", range: "A1", value: 2 }, { op: "set", range: "A2", value: 0.256 }, { op: "format", range: "A2", format: "percent", decimals: 1 }, { op: "set", range: "A3", value: 46_143 }, { op: "format", range: "A3", format: "date" },
    { op: "set", range: "A4", value: 10 }, { op: "format", range: "A4", format: "currency" }, { op: "set", range: "B1", value: '=IFS(A1=2,"IFS(")' }, { op: "add_tab", name: "Soma/2026" }, { op: "set", range: "'Soma/2026'!A1", value: "=SUM(Dados!A1:A1)" },
    { op: "resize", tab: "Dados", axis: "cols", at: 1, count: 1, size: 200 }, { op: "resize", tab: "Dados", axis: "rows", at: 2, count: 1, size: 60 }, { op: "hide", tab: "Dados", axis: "cols", at: 3, count: 1 }
  ])
  const bytes = await exportXlsx(wb, "pt-BR")
  const raw = XLSX.read(bytes, { type: "array", cellNF: true, xlfn: true })
  expect(raw.Sheets.Dados!.B1!.f).toBe('_xlfn.IFS(A1=2,"IFS(")') // the text stays as it is
  expect([raw.Sheets.Dados!.A3!.z, raw.Sheets.Dados!.A4!.z]).toEqual(["dd/mm/yyyy", '"R$" #,##0.00'])
  const back = importXlsx(bytes)
  expect(back.tabOrder.map((id) => back.tabs[id]!.name)).toEqual(["Dados", "Soma 2026"])
  expect([value(back, 0, 0), value(back, 0, 1), value(back, 0, 0, 1)]).toEqual([2, "IFS(", 2])
  expect(cell(back, 0, 0, 1)?.f).toContain("SUM(")
  expect([cell(back, 1, 0)?.s, cell(back, 2, 0)?.s, cell(back, 3, 0)?.s]).toEqual(["f=percent;d=1", "f=date", "f=currency;d=2"])
  const tab = tabOf(back)
  expect([tab.widths?.[tab.cols[0]!], tab.heights?.[tab.rows[1]!], tab.hiddenCols]).toEqual([200, 60, { [tab.cols[2]!]: true }])
})

test("a formula the engine cannot run keeps the value Excel saved; one that reaches past the data stays a formula", () => {
  const wb = importXlsx(file({
    S: { "!ref": "A1:A5", A1: { t: "n", v: 1 }, A2: { t: "n", v: 9, f: "NOVEL.FN(A1)" }, A3: { t: "n", v: 7, f: "SUM(A:A)" }, A4: { t: "n", v: 1, f: "SUM(B1:B900)+A1" }, A5: { t: "n", v: 3, f: "SomeName+1" } }
  }))
  expect([cell(wb, 1, 0), cell(wb, 2, 0)]).toEqual([{ v: 9 }, { v: 7 }])
  expect(cell(wb, 3, 0)?.f).toBeDefined()
  expect(value(wb, 3, 0)).toBe(1)
  expect(tabOf(wb).rows).toHaveLength(900)
  expect(cell(wb, 4, 0)).toEqual({ v: 3 })
})

test("a time comes as its text, foreign money as a number, and 1904 dates on the right day", () => {
  const wb = importXlsx(file({ S: { "!ref": "A1:A2", A1: { t: "n", v: 0.5, z: "h:mm" }, A2: { t: "n", v: 5, z: "[$€-407]#,##0.00" } } }))
  expect([cell(wb, 0, 0), cell(wb, 1, 0)]).toEqual([{ v: "12:00" }, { v: 5, s: "f=number;d=2" }])
  const mac = importXlsx(file({ S: { "!ref": "A1", A1: { t: "n", v: 44_681, z: "yyyy-mm-dd" } } }, { WBProps: { date1904: true } }))
  expect(cell(mac, 0, 0)).toEqual({ v: 46_143, s: "f=date" })
})

test("xlsx carries the look: text, fill, borders, alignment, frozen panes, dropdowns and rules", async () => {
  const wb = book([
    { op: "set", range: "A1", value: "Total" }, { op: "format", range: "A1", bold: true, textColor: "#112233", fillColor: "#ff0000", borders: "bottom", align: "center", wrap: true, valign: "top" },
    { op: "format", range: "D9", fillColor: "blue" }, { op: "cell_type", range: "B1:B2", type: "list", options: ["Sim", 'Um "não"'] }, { op: "cell_type", range: "C1", type: "list", options: ["a,b"] },
    { op: "freeze", tab: "Dados", rows: 1, cols: 2 }, { op: "add_rule", range: "A2:A5", when: "gt", a: 10, fillColor: "green", bold: true }, { op: "add_rule", range: "B2:B5", when: "contains", a: 'x*"', strike: true },
    { op: "add_rule", range: "C2:C5", when: "between", a: "2026-05-02", b: "2026-05-01", italic: true }
  ])
  const read = new ExcelJS.Workbook()
  await read.xlsx.load((await exportXlsx(wb, "en")).buffer as ArrayBuffer)
  const sheet = read.getWorksheet("Dados")!
  const a1 = sheet.getCell("A1")
  expect([a1.font.bold, a1.font.color?.argb, a1.border.bottom?.style, a1.border.top]).toEqual([true, "FF112233", "thin", undefined])
  expect(a1.fill).toMatchObject({ pattern: "solid", fgColor: { argb: "FFFFB3B3" } })
  expect(a1.alignment).toMatchObject({ horizontal: "center", vertical: "top", wrapText: true })
  expect(sheet.getCell("D9").fill).toMatchObject({ pattern: "solid" }) // an empty cell keeps its colour
  expect(sheet.views[0]).toMatchObject({ state: "frozen", xSplit: 2, ySplit: 1 })
  expect(sheet.getCell("B2").dataValidation).toMatchObject({ type: "list", formulae: ['"Sim,Um ""não"""'] })
  expect(sheet.getCell("C1").dataValidation).toBeUndefined()
  const rules = (sheet as unknown as { conditionalFormattings: Array<{ ref: string; rules: Array<{ formulae: string[] }> }> }).conditionalFormattings
  expect(rules.map((x) => [x.ref, x.rules[0]!.formulae[0]])).toEqual([
    ["A2:A5", "AND(ISNUMBER(A2),A2>10)"], ["B2:B5", 'ISNUMBER(SEARCH("x~*""",B2))'], ["C2:C5", "AND(ISNUMBER(C2),C2>=46143,C2<=46144)"]
  ])
})
