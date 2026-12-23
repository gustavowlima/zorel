// The workbook inside a Y.Doc (spec 044, plan section 9). `tabOrder` is a Y.Array of tab ids, `tabs` a Y.Map of tab id ->
// Y.Map { id, name, rows: Y.Array<id>, cols: Y.Array<id>, cells: Y.Map<"rowId:colId", {v,f,s}>, freezeRows?, freezeCols?,
// and one flat key per entry of a layout map ("w:<colId>": px, see `MAPS`) } (flat, so two people creating the first width at once still both land). A cell is replaced whole, so two people editing different cells never conflict. The server
// adapter and the web editor both read and write the doc through this file (subpath `@zorel/sheet-core/yjs`).
import * as Y from "yjs"
import type { Cell, Freeze, Layout, Tab, Workbook } from "./types"

export const tabsOf = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>("tabs")
export const orderOf = (doc: Y.Doc) => doc.getArray<string>("tabOrder")
export const cellsOf = (doc: Y.Doc, tabId: string) => tabsOf(doc).get(tabId)?.get("cells") as Y.Map<Cell> | undefined

const WIDTH_PREFIX = "w:"
/** Each layout map of a tab and the prefix its entries have in the Y.Map. A new map is one line here. */
const MAPS: { readonly [K in keyof Layout]-?: string } = { widths: WIDTH_PREFIX, heights: "rh:", hiddenRows: "hr:", hiddenCols: "hc:", lists: "l:", rules: "cf:" }
export const LAYOUT_MAPS = Object.keys(MAPS) as ReadonlyArray<keyof Layout>
/** The keys of the tab map that hold layout, for observers that must tell them from structure. */
export const isLayoutKey = (key: string) => key === "freezeRows" || key === "freezeCols" || Object.values(MAPS).some((prefix) => key.startsWith(prefix))

const sameCell = (a: Cell | undefined, b: Cell | undefined) => a?.v === b?.v && a?.f === b?.f && a?.s === b?.s

/** The layout of one tab map: its maps and freeze (each left out when there is none). */
export function layoutOf(tab: Y.Map<unknown>): Layout & Pick<Tab, "freeze"> {
  const out: Record<string, Record<string, unknown>> = {}
  for (const [k, v] of tab) {
    const name = LAYOUT_MAPS.find((map) => k.startsWith(MAPS[map]))
    if (!name) continue
    out[name] ??= {}
    out[name][k.slice(MAPS[name].length)] = v
  }
  const [rows, cols] = [Number(tab.get("freezeRows") ?? 0), Number(tab.get("freezeCols") ?? 0)]
  return { ...(out as Layout), ...(rows || cols ? { freeze: { rows, cols } } : {}) }
}

/** The ids of a list, once each: two people moving the same row at once may leave it in the list twice. */
const idsOf = (list: unknown) => [...new Set((list as Y.Array<string>).toArray())]

export function readWorkbook(doc: Y.Doc): Workbook {
  const tabs: Record<string, Tab> = {}
  for (const [id, tab] of tabsOf(doc)) {
    tabs[id] = {
      id,
      name: String(tab.get("name") ?? ""),
      rows: idsOf(tab.get("rows")),
      cols: idsOf(tab.get("cols")),
      cells: (tab.get("cells") as Y.Map<Cell>).toJSON() as Record<string, Cell>,
      ...layoutOf(tab)
    }
  }
  return { tabOrder: orderOf(doc).toArray().filter((id) => tabs[id]), tabs }
}

/** A block of ids that only changed places: the shorter side is taken out and put back, so an id someone else inserts meanwhile stays. */
function syncMove(list: Y.Array<string>, next: readonly string[]): boolean {
  const now = list.toArray()
  if (now.length !== next.length) return false
  let [from, to] = [0, now.length]
  while (from < to && now[from] === next[from]) from++
  while (to > from && now[to - 1] === next[to - 1]) to--
  const cut = now.indexOf(next[from]!, from)
  const [head, tail] = [now.slice(from, cut), now.slice(cut, to)]
  if (cut <= from || [...tail, ...head].some((id, i) => id !== next[from + i])) return false
  if (head.length <= tail.length) {
    list.delete(from, head.length)
    list.insert(from + tail.length, head)
  } else {
    list.delete(cut, tail.length)
    list.insert(from, tail)
  }
  return true
}

/** Make `list` equal `next` (ids are unique: delete what is gone, insert what is new, the rest stays where it is). */
function syncIds(list: Y.Array<string>, next: readonly string[]) {
  if (syncMove(list, next)) return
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
  for (const name of LAYOUT_MAPS) {
    const [prefix, map] = [MAPS[name], tab[name] as Record<string, unknown> | undefined]
    if (!map) continue
    for (const k of [...y.keys()]) if (k.startsWith(prefix) && !(k.slice(prefix.length) in map)) y.delete(k)
    for (const [k, v] of Object.entries(map)) if (JSON.stringify(y.get(prefix + k)) !== JSON.stringify(v)) y.set(prefix + k, v)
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
