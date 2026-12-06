// The workbook inside a Y.Doc (spec 044, plan section 9). `tabOrder` is a Y.Array of tab ids, `tabs` a Y.Map of tab id ->
// Y.Map { id, name, rows: Y.Array<id>, cols: Y.Array<id>, cells: Y.Map<"rowId:colId", {v,f,s}>, "w:<colId>"?: px,
// freezeRows?, freezeCols? } (layout is flat keys, so two people creating the first width at once still both land). A cell is replaced whole, so two people editing different cells never conflict. The server
// adapter and the web editor both read and write the doc through this file (subpath `@zorel/sheet-core/yjs`).
import * as Y from "yjs"
import type { Cell, Freeze, Tab, Workbook } from "./types.ts"

export const tabsOf = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>("tabs")
export const orderOf = (doc: Y.Doc) => doc.getArray<string>("tabOrder")
export const cellsOf = (doc: Y.Doc, tabId: string) => tabsOf(doc).get(tabId)?.get("cells") as Y.Map<Cell> | undefined

/** The keys of the tab map that hold layout (a width or a freeze count), for observers that must tell them from structure. */
export const WIDTH_PREFIX = "w:"
export const isLayoutKey = (key: string) => key.startsWith(WIDTH_PREFIX) || key === "freezeRows" || key === "freezeCols"

const sameCell = (a: Cell | undefined, b: Cell | undefined) => a?.v === b?.v && a?.f === b?.f && a?.s === b?.s

/** The layout of one tab map: its widths and freeze (each left out when there is none). */
export function layoutOf(tab: Y.Map<unknown>): Pick<Tab, "widths" | "freeze"> {
  const widths: Record<string, number> = {}
  for (const [k, v] of tab) if (k.startsWith(WIDTH_PREFIX)) widths[k.slice(WIDTH_PREFIX.length)] = Number(v)
  const [rows, cols] = [Number(tab.get("freezeRows") ?? 0), Number(tab.get("freezeCols") ?? 0)]
  return { ...(Object.keys(widths).length ? { widths } : {}), ...(rows || cols ? { freeze: { rows, cols } } : {}) }
}

export function readWorkbook(doc: Y.Doc): Workbook {
  const tabs: Record<string, Tab> = {}
  for (const [id, tab] of tabsOf(doc)) {
    tabs[id] = {
      id,
      name: String(tab.get("name") ?? ""),
      rows: (tab.get("rows") as Y.Array<string>).toArray(),
      cols: (tab.get("cols") as Y.Array<string>).toArray(),
      cells: (tab.get("cells") as Y.Map<Cell>).toJSON() as Record<string, Cell>,
      ...layoutOf(tab)
    }
  }
  return { tabOrder: orderOf(doc).toArray().filter((id) => tabs[id]), tabs }
}

/** Make `list` equal `next` (ids are unique: delete what is gone, insert what is new, the rest stays where it is). */
function syncIds(list: Y.Array<string>, next: readonly string[]) {
  const want = new Set(next)
  for (let i = list.length - 1; i >= 0; i--) if (!want.has(list.get(i))) list.delete(i, 1)
  next.forEach((id, i) => {
    if (list.get(i) !== id) list.insert(i, [id])
  })
  if (list.length !== next.length || next.some((id, i) => list.get(i) !== id)) {
    list.delete(0, list.length)
    list.insert(0, [...next])
  }
}

function syncCells(cells: Y.Map<Cell>, next: Record<string, Cell>) {
  for (const k of [...cells.keys()]) if (!(k in next)) cells.delete(k)
  for (const [k, cell] of Object.entries(next)) if (!sameCell(cells.get(k), cell)) cells.set(k, cell)
}

/** Layout is only synced when the workbook being written carries it, so a writer that never heard of it cannot wipe it. */
function syncLayout(y: Y.Map<unknown>, tab: Tab) {
  if (tab.widths) {
    for (const k of [...y.keys()]) if (k.startsWith(WIDTH_PREFIX) && !((k.slice(WIDTH_PREFIX.length)) in tab.widths)) y.delete(k)
    for (const [k, px] of Object.entries(tab.widths)) if (y.get(WIDTH_PREFIX + k) !== px) y.set(WIDTH_PREFIX + k, px)
  }
  if (tab.freeze) {
    if (y.get("freezeRows") !== tab.freeze.rows) y.set("freezeRows", tab.freeze.rows)
    if (y.get("freezeCols") !== tab.freeze.cols) y.set("freezeCols", tab.freeze.cols)
  }
}

/** Write `next` into the doc as the smallest change (one transaction). `origin` tells observers who wrote. */
export function writeWorkbook(doc: Y.Doc, next: Workbook, origin?: unknown) {
  doc.transact(() => {
    const tabs = tabsOf(doc)
    for (const id of [...tabs.keys()]) if (!next.tabs[id]) tabs.delete(id)
    for (const tab of Object.values(next.tabs)) {
      let y = tabs.get(tab.id)
      if (!y) {
        y = new Y.Map<unknown>()
        y.set("id", tab.id)
        y.set("rows", new Y.Array<string>())
        y.set("cols", new Y.Array<string>())
        y.set("cells", new Y.Map<Cell>())
        tabs.set(tab.id, y)
      }
      if (y.get("name") !== tab.name) y.set("name", tab.name)
      syncIds(y.get("rows") as Y.Array<string>, tab.rows)
      syncIds(y.get("cols") as Y.Array<string>, tab.cols)
      syncCells(y.get("cells") as Y.Map<Cell>, tab.cells)
      syncLayout(y, tab)
    }
    syncIds(orderOf(doc), next.tabOrder)
  }, origin)
}

/** A cell edit or a batch of them: `null` empties a cell. One transaction, so one undo step. */
export function writeCells(doc: Y.Doc, tabId: string, entries: ReadonlyArray<readonly [key: string, cell: Cell | null]>, origin?: unknown) {
  const cells = cellsOf(doc, tabId)
  if (!cells) return
  doc.transact(() => {
    for (const [key, cell] of entries) {
      if (cell === null) cells.delete(key)
      else if (!sameCell(cells.get(key), cell)) cells.set(key, cell)
    }
  }, origin)
}

/** One column's width in px; `null` goes back to the default. Replaced whole, so two people on two columns never conflict. */
export function writeWidth(doc: Y.Doc, tabId: string, colId: string, px: number | null, origin?: unknown) {
  const tab = tabsOf(doc).get(tabId)
  if (!tab) return
  doc.transact(() => (px === null ? tab.delete(WIDTH_PREFIX + colId) : tab.set(WIDTH_PREFIX + colId, px)), origin)
}

/** Freeze the first `rows` rows and `cols` columns of a tab (0, 0 unfreezes). */
export function writeFreeze(doc: Y.Doc, tabId: string, freeze: Freeze, origin?: unknown) {
  const tab = tabsOf(doc).get(tabId)
  if (!tab) return
  doc.transact(() => {
    tab.set("freezeRows", freeze.rows)
    tab.set("freezeCols", freeze.cols)
  }, origin)
}

/** A Yjs update that holds exactly this workbook (what `empty()` and imports return). */
export function updateOf(wb: Workbook): Uint8Array {
  const doc = new Y.Doc()
  writeWorkbook(doc, wb)
  const update = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  return update
}

/** A number that grows with every change anyone makes to the doc (the sum of the state vector's clocks). */
export function versionOf(doc: Y.Doc): number {
  let sum = 0
  for (const clock of Y.decodeStateVector(Y.encodeStateVector(doc)).values()) sum += clock
  return sum
}
