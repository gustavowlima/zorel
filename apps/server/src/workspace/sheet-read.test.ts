import { expect, test } from "bun:test"
import { SHEET_LIMITS } from "@zorel/contracts/files"
import * as XLSX from "xlsx"
import { checkZip, readSheet } from "./sheet-read"

const bytes = (s: string) => new TextEncoder().encode(s)
const xlsx = (book: XLSX.WorkBook) => new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer)

test("csv: BOM, quoted newline and comma, short rows", () => {
  const out = readSheet(bytes('﻿name,note\n"Ana","line one\nline two"\n"a,b",\nonly'), "csv")
  expect(out.tabs[0]!.rows).toEqual([["name", "note"], ["Ana", "line one\nline two"], ["a,b", ""], ["only", ""]])
  expect(out.tabs[0]!.truncatedRows).toBe(false)
})

test("csv: the first line says the separator, not the commas of the numbers or of a quoted name", () => {
  const rows = (s: string) => readSheet(bytes(s), "csv").tabs[0]!.rows
  expect(rows("nome;valor;obs\r\nAna;1.234,56;a, b, c, d\r\n")).toEqual([["nome", "valor", "obs"], ["Ana", "1.234,56", "a, b, c, d"]])
  expect(rows('"a, b, c";d\n1,5;2')).toEqual([["a, b, c", "d"], ["1,5", "2"]])
  expect(rows("a\tb\n1,5\t2,5")).toEqual([["a", "b"], ["1,5", "2,5"]])
  expect(rows('"a;b;c",d\n1,2')).toEqual([["a;b;c", "d"], ["1", "2"]])
  expect(rows("a|b\n1|2")).toEqual([["a", "b"], ["1", "2"]])
  expect(rows("sep=;\na;b\n1,5;2")).toEqual([["a", "b"], ["1,5", "2"]])
})

test("xlsx: three tabs, dates and numbers formatted by their cell format", () => {
  const book = XLSX.utils.book_new()
  const one = XLSX.utils.aoa_to_sheet([["day", "total"], [new Date(Date.UTC(2026, 0, 15)), 1234.5]], { cellDates: true })
  one["A2"]!.z = "yyyy-mm-dd"
  one["B2"]!.z = "#,##0.00"
  XLSX.utils.book_append_sheet(book, one, "Sales")
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["x"]]), "Two")
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["y"]]), "Three")
  const out = readSheet(xlsx(book), "sheet")
  expect(out.tabs.map((t) => t.name)).toEqual(["Sales", "Two", "Three"])
  expect(out.tabs[0]!.rows[1]).toEqual(["2026-01-15", "1,234.50"])
})

test("caps: rows, columns and tabs say they were cut", () => {
  const lines = Array.from({ length: SHEET_LIMITS.rows + 5 }, (_, i) => String(i)).join("\n")
  const tall = readSheet(bytes(lines), "csv").tabs[0]!
  expect([tall.truncatedRows, tall.rows.length]).toEqual([true, SHEET_LIMITS.rows])
  const wide = Array.from({ length: SHEET_LIMITS.cols + 3 }, (_, i) => String(i)).join(",")
  const out = readSheet(bytes(wide), "csv").tabs[0]!
  expect([out.truncatedCols, out.rows[0]!.length]).toEqual([true, SHEET_LIMITS.cols])
  const book = XLSX.utils.book_new()
  for (let i = 0; i < SHEET_LIMITS.tabs + 2; i++) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[i]]), `T${i}`)
  const many = readSheet(xlsx(book), "sheet")
  expect([many.tabs.length, many.truncatedTabs]).toEqual([SHEET_LIMITS.tabs, true])
})

test("zip bomb fixture: a header that claims a huge unpack is refused before parsing", () => {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["a"]]), "S")
  const good = xlsx(book)
  expect(() => checkZip(good)).not.toThrow()
  const bomb = good.slice()
  const view = new DataView(bomb.buffer)
  let eocd = -1
  for (let i = bomb.length - 22; i >= 0 && eocd < 0; i--) if (view.getUint32(i, true) === 0x06054b50) eocd = i
  view.setUint32(view.getUint32(eocd + 16, true) + 24, 0x7fffffff, true) // the first entry claims 2 GB unpacked
  expect(() => readSheet(bomb, "sheet")).toThrow("unpacks too large")
  expect(() => readSheet(bytes("not a zip at all"), "sheet")).toThrow()
})
