// A csv or xlsx read for viewing (spec 043 §2-3): parsed on the server with caps (bytes, zip entries and their unpacked
// size, rows, columns, tabs) into rows of formatted text. The page never loads a spreadsheet parser. Nothing is run:
// formulas show the cached value the file carries.
import { SHEET_LIMITS, type SheetPreview } from "@zorel/contracts/files"
import * as XLSX from "xlsx"

// An xlsx is a zip: its own header claims how large it unpacks to. Over these, it is a bomb, not a spreadsheet.
const MAX_ENTRIES = 1000
const MAX_UNPACKED = 100 * 1024 * 1024
const EOCD = 0x06054b50
const CENTRAL = 0x02014b50

/** Throws unless the zip's central directory is sound and its entries unpack within the caps (zip64 is refused). */
export function checkZip(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (view.getUint32(i, true) === EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error("not a zip")
  const count = view.getUint16(eocd + 10, true)
  let at = view.getUint32(eocd + 16, true)
  if (count > MAX_ENTRIES || count === 0xffff || at === 0xffffffff) throw new Error("too many entries")
  let unpacked = 0
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL) throw new Error("bad central directory")
    const size = view.getUint32(at + 24, true)
    if (size === 0xffffffff) throw new Error("zip64")
    unpacked += size
    if (unpacked > MAX_UNPACKED) throw new Error("unpacks too large")
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
}

const SEPARATORS = [",", "\t", ";"]
/**
 * What separates the cells of a csv: the most used of `,`, tab and `;` in its first line, outside quotes. The rows below
 * would mislead: decimal commas outnumber the `;` of an Excel in Portuguese. None of them there: undefined, a guess.
 */
export function csvSeparator(bytes: Uint8Array): string | undefined {
  const [head = ""] = new TextDecoder().decode(bytes).replace(/"[^"]*"?/g, "").split(/[\r\n]/, 1)
  const [best] = SEPARATORS.map((sep) => ({ sep, count: head.split(sep).length - 1 })).sort((a, b) => b.count - a.count)
  return best!.count > 0 && best!.count >= head.split("|").length - 1 ? best!.sep : undefined
}

const cut = <T>(items: ReadonlyArray<T>, max: number) => ({ items: items.slice(0, max), over: items.length > max })

export function readSheet(bytes: Uint8Array, kind: "csv" | "sheet", limits: { readonly rows: number; readonly cols: number; readonly tabs: number } = SHEET_LIMITS): SheetPreview {
  let book: XLSX.WorkBook
  if (kind === "csv") {
    // sheetRows stops the parser after the rows we show (+1 to know there were more); TextDecoder drops a BOM.
    const FS = csvSeparator(bytes)
    book = XLSX.read(new TextDecoder().decode(bytes), { type: "string", sheetRows: limits.rows + 1, ...(FS && { FS }) })
  } else {
    checkZip(bytes)
    book = XLSX.read(bytes, { type: "array", sheetRows: limits.rows + 1, cellFormula: false, cellHTML: false })
  }
  const names = cut(book.SheetNames, limits.tabs)
  return {
    truncatedTabs: names.over,
    tabs: names.items.map((name) => {
      const grid = XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name]!, { header: 1, raw: false, defval: "", blankrows: true })
      const rows = cut(grid, limits.rows)
      const wide = rows.items.some((r) => r.length > limits.cols)
      return { name, rows: rows.items.map((r) => r.slice(0, limits.cols).map(String)), truncatedRows: rows.over, truncatedCols: wide }
    })
  }
}
