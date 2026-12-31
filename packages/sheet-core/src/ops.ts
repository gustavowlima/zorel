// Workbook operations. `applyOps` works on a copy and is all or nothing: any failure throws SheetError and the input
// workbook is untouched. Ops use the contract's shape (`SheetOp`), ranges are A1 text.
import type { SheetOp } from "@zorel/contracts/sheet"
import { mapNode, printCanonical, type Node } from "./formula/ast"
import { compare } from "./formula/coerce"
import { Engine } from "./formula/engine"
import { parseFormula } from "./formula/parser"
import { parseInput } from "./format"
import { areaOf, keepEnds, kindOfCondition } from "./rules"
import { patchStyle, styleId, withBorders, type Style, type StylePatch } from "./style"
import { cellKey, isError, LIMITS, SheetError, type Cell, type Axis, type ErrorCode, type Rule, type Tab, type Workbook } from "./types"
import { CONDITIONS } from "./view"
import { a1Of, checkLimits, findTab, makeTab, parseA1Range, positionOf, randomId, toCanonical, uniqueIds, type IdGen } from "./workbook"

export type OpsOptions = { idGen?: IdGen; seed?: string; now?: number }
export type OpsResult = { workbook: Workbook; errors: { cell: string; error: ErrorCode }[] }

type Written = { tab: Tab; row: string; col: string }
type Ctx = { wb: Workbook; gen: IdGen; written: Written[] }
type Target = ReturnType<typeof target>

function fail(message: string): never {
  throw new SheetError(message)
}
const tabNamed = (wb: Workbook, name: string): Tab => findTab(wb, name) ?? fail(`unknown tab "${name}"`)

/** Resolve "Tab!A1:B2" (tab optional: the first tab); with `grow` the tab is extended to hold the range. */
function target(ctx: Ctx, text: string, grow: boolean) {
  const r = parseA1Range(text)
  const tab = r.tab === undefined ? ctx.wb.tabs[ctx.wb.tabOrder[0]!]! : tabNamed(ctx.wb, r.tab)
  if (r.r2 >= LIMITS.rows || r.c2 >= LIMITS.cols) fail(`range ${text} is outside the sheet limits`)
  if ((r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1) > LIMITS.cells) fail(`range ${text} is too large`)
  if (grow) {
    const [nextRow, nextCol] = [uniqueIds(tab.rows, ctx.gen), uniqueIds(tab.cols, ctx.gen)]
    while (tab.rows.length <= r.r2) tab.rows.push(nextRow())
    while (tab.cols.length <= r.c2) tab.cols.push(nextCol())
  } else {
    r.r2 = Math.min(r.r2, tab.rows.length - 1)
    r.c2 = Math.min(r.c2, tab.cols.length - 1)
  }
  return { ...r, tab }
}

const each = (t: Target, f: (rowId: string, colId: string, dr: number, dc: number) => void) => {
  for (let r = t.r1; r <= t.r2; r++) for (let c = t.c1; c <= t.c2; c++) f(t.tab.rows[r]!, t.tab.cols[c]!, r - t.r1, c - t.c1)
}

/** Give each cell of the range the style id `next` makes from its own and its place in the range. */
const restyle = (t: Target, next: (id: string | undefined, dr: number, dc: number) => string | undefined) =>
  each(t, (rowId, colId, dr, dc) => {
    const { s: old, ...rest } = t.tab.cells[cellKey(rowId, colId)] ?? {}
    const s = next(old, dr, dc)
    putCell(t.tab, rowId, colId, s !== undefined ? { ...rest, s } : rest)
  })

/** Replace a cell whole; an empty cell is removed. */
function putCell(tab: Tab, rowId: string, colId: string, next: Cell) {
  const k = cellKey(rowId, colId)
  const clean: Cell = {}
  if (next.f !== undefined) clean.f = next.f
  else if (next.v !== undefined && next.v !== null) clean.v = next.v
  if (next.s !== undefined) clean.s = next.s
  if (Object.keys(clean).length) tab.cells[k] = clean
  else delete tab.cells[k]
}

type FormatOp = Extract<SheetOp, { op: "format" }>
/** The style fields a format op sets: the op's names mapped to the style's, only the ones it gave. */
const FIELD_OF: ReadonlyArray<readonly [keyof FormatOp, keyof StylePatch]> = [
  ["bold", "b"], ["italic", "i"], ["underline", "u"], ["strike", "x"], ["wrap", "wr"], ["align", "al"], ["valign", "va"], ["textColor", "tc"], ["fillColor", "fc"], ["decimals", "d"]
]
function patchOf(op: FormatOp): StylePatch {
  const out: Record<string, unknown> = {}
  for (const [from, to] of FIELD_OF) {
    const v = op[from]
    if (v !== undefined) out[to] = v === false || v === "middle" ? null : v // a flag is on or absent, the middle is the default
  }
  if (op.format !== undefined) out.f = op.format === "general" ? null : op.format
  return out as StylePatch
}

const OPS: { [K in SheetOp["op"]]: (ctx: Ctx, op: Extract<SheetOp, { op: K }>) => void } = {
  set(ctx, op) {
    const t = target(ctx, op.range, true)
    // A string is typed input (as if a person typed it); a larger range repeats it like the fill handle.
    const typed = typeof op.value === "string" ? parseInput(op.value, "en") : { value: op.value }
    each(t, (rowId, colId, dr, dc) => {
      const s = t.tab.cells[cellKey(rowId, colId)]?.s
      const next: Cell = s !== undefined ? { s } : {}
      if ("formula" in typed) next.f = toCanonical(typed.formula, { wb: ctx.wb, tabId: t.tab.id, locale: "en" }, { rows: dr, cols: dc })
      else next.v = typed.value
      putCell(t.tab, rowId, colId, next)
      ctx.written.push({ tab: t.tab, row: rowId, col: colId })
    })
  },
  clear(ctx, op) {
    const t = target(ctx, op.range, false)
    each(t, (rowId, colId) => {
      const s = t.tab.cells[cellKey(rowId, colId)]?.s
      putCell(t.tab, rowId, colId, s !== undefined ? { s } : {})
    })
  },
  format(ctx, op) {
    const t = target(ctx, op.range, true)
    const patch = patchOf(op)
    const [h, w] = [t.r2 - t.r1, t.c2 - t.c1]
    restyle(t, (id, dr, dc) => {
      const s = patchStyle(id, patch)
      return op.borders ? withBorders(s, op.borders, { first: { r: dr === 0, c: dc === 0 }, last: { r: dr === h, c: dc === w } }) : s
    })
  },
  insert_rows: (ctx, op) => insert(ctx, tabNamed(ctx.wb, op.tab), "rows", op.at, op.count),
  insert_cols: (ctx, op) => insert(ctx, tabNamed(ctx.wb, op.tab), "cols", op.at, op.count),
  delete_rows: (ctx, op) => remove(ctx.wb, tabNamed(ctx.wb, op.tab), "rows", op.at, op.count),
  delete_cols: (ctx, op) => remove(ctx.wb, tabNamed(ctx.wb, op.tab), "cols", op.at, op.count),
  add_tab(ctx, op) {
    if (findTab(ctx.wb, op.name)) fail(`tab "${op.name}" already exists`)
    const tab = makeTab(op.name, 100, 26, ctx.gen, Object.keys(ctx.wb.tabs))
    ctx.wb.tabs[tab.id] = tab
    ctx.wb.tabOrder.push(tab.id)
  },
  rename_tab(ctx, op) {
    const tab = tabNamed(ctx.wb, op.tab)
    const clash = findTab(ctx.wb, op.name)
    if (clash && clash !== tab) fail(`tab "${op.name}" already exists`)
    tab.name = op.name
  },
  delete_tab(ctx, op) {
    const tab = tabNamed(ctx.wb, op.tab)
    if (ctx.wb.tabOrder.length === 1) fail("a workbook needs at least one tab")
    delete ctx.wb.tabs[tab.id]
    ctx.wb.tabOrder = ctx.wb.tabOrder.filter((id) => id !== tab.id)
  },
  sort(ctx, op) {
    const t = target(ctx, op.range, false)
    const col = t.c1 + op.by - 1
    if (col > t.c2) fail("sort column is outside the range")
    const rows = t.tab.rows.slice(t.r1, t.r2 + 1)
    const cols = t.tab.cols.slice(t.c1, t.c2 + 1)
    const engine = new Engine(ctx.wb)
    const rank = (v: ReturnType<Engine["value"]>) => (v === null || v === "" ? 2 : isError(v) ? 1 : 0)
    const order = rows.map((id, i) => ({ id, i, key: engine.value(t.tab.id, id, t.tab.cols[col]!) })).sort((a, b) => {
      const [ra, rb] = [rank(a.key), rank(b.key)]
      if (ra !== rb) return ra - rb // errors, then blanks, always last
      const d = ra === 0 ? compare(a.key, b.key) : 0
      return (op.order === "asc" ? d : -d) || a.i - b.i
    })
    const before = new Map(rows.map((id) => [id, cols.map((c) => t.tab.cells[cellKey(id, c)])]))
    order.forEach(({ id: from }, i) => {
      const to = rows[i]!
      cols.forEach((c, ci) => {
        const cell = before.get(from)![ci]
        putCell(t.tab, to, c, cell ? { ...cell, ...(cell.f !== undefined ? { f: moveSameRow(cell.f, from, to) } : {}) } : {})
      })
    })
  },
  move(ctx, op) {
    const tab = tabNamed(ctx.wb, op.tab)
    const list = tab[op.axis]
    const moved = new Set(blockOf(tab, op.axis, op.at, op.count))
    if (op.to > list.length + 1) fail(`position ${op.to} is past the end`)
    const stays = (id: string) => !moved.has(id)
    setIds(ctx.wb, tab, op.axis, [...list.slice(0, op.to - 1).filter(stays), ...moved, ...list.slice(op.to - 1).filter(stays)], moved)
  },
  hide: (ctx, op) => setHidden(tabNamed(ctx.wb, op.tab), op.axis, op.at, op.count, true),
  unhide: (ctx, op) => setHidden(tabNamed(ctx.wb, op.tab), op.axis, op.at, op.count, false),
  resize(ctx, op) {
    const tab = tabNamed(ctx.wb, op.tab)
    const key = LAYOUT_OF[op.axis].size
    tab[key] ??= {}
    const sizes = tab[key]
    for (const id of blockOf(tab, op.axis, op.at, op.count)) {
      if (op.size === null) delete sizes[id]
      else sizes[id] = Math.round(op.size)
    }
  },
  freeze(ctx, op) {
    tabNamed(ctx.wb, op.tab).freeze = { rows: op.rows, cols: op.cols }
  },
  cell_type(ctx, op) {
    const t = target(ctx, op.range, true)
    const kind = op.type === "checkbox" ? "check" : op.type === "list" ? `list:${listFor(t.tab, op.options ?? fail("a list needs options"), op.list, ctx.gen)}` : null
    restyle(t, (s) => patchStyle(s, { k: kind }))
  },
  add_rule(ctx, op) {
    const t = target(ctx, op.range, true)
    const when = { op: op.when, ...(op.a !== undefined ? { a: String(op.a) } : {}), ...(op.b !== undefined ? { b: String(op.b) } : {}) }
    const kind = kindOfCondition(when)
    const needs = CONDITIONS[kind].find((def) => def.op === op.when)?.operands ?? 0
    for (const value of [when.a, when.b].slice(0, needs)) {
      if (!value || (kind === "number" && !Number.isFinite(Number(value)))) fail(`the rule "${op.when}" needs ${needs === 2 ? "a and b" : "a"}${kind === "number" ? " as numbers" : ""}`)
    }
    const s = styleId({ ...(op.bold && { b: true }), ...(op.italic && { i: true }), ...(op.strike && { x: true }), ...(op.textColor && { tc: op.textColor }), ...(op.fillColor && { fc: op.fillColor }) } as Style) ?? fail("a rule needs a colour, bold, italic or strike")
    t.tab.rules ??= {}
    const rules: Record<string, Rule> = t.tab.rules
    rules[uniqueIds(Object.keys(rules), ctx.gen)()] = { n: Math.max(0, ...Object.values(rules).map((rule) => rule.n)) + 1, area: areaOf(t.tab, t), when, s }
  },
  delete_rule(ctx, op) {
    const tab = tabNamed(ctx.wb, op.tab)
    if (!tab.rules?.[op.rule]) fail(`unknown rule "${op.rule}"`)
    delete tab.rules![op.rule]
  }
}

function setHidden(tab: Tab, axis: Axis, at: number, count: number, on: boolean) {
  const key = LAYOUT_OF[axis].hidden
  tab[key] ??= {}
  const hidden = tab[key]
  for (const id of blockOf(tab, axis, at, count)) {
    if (on) hidden[id] = true
    else delete hidden[id]
  }
  if (tab[axis].every((id) => hidden[id])) fail(`at least one of the ${axis} must stay visible`)
}

/** The id of the dropdown with these options: `id` when it is one of the tab's (its options change), one that already has them, or a new one. */
function listFor(tab: Tab, given: readonly string[], id: string | undefined, gen: IdGen): string {
  const options = [...new Set(given)]
  tab.lists ??= {}
  const lists = tab.lists
  const key = id !== undefined && lists[id] ? id : (Object.keys(lists).find((k) => JSON.stringify(lists[k]) === JSON.stringify(options)) ?? uniqueIds(Object.keys(lists), gen)())
  lists[key] = options
  return key
}

const LAYOUT_OF = { rows: { size: "heights", hidden: "hiddenRows" }, cols: { size: "widths", hidden: "hiddenCols" } } as const

/** The ids of a block of rows or columns; `at` is 1-based and the block must start inside the sheet. */
function blockOf(tab: Tab, axis: Axis, at: number, count: number): string[] {
  const ids = tab[axis].slice(at - 1, at - 1 + count)
  return ids.length ? ids : fail(`position ${at} is past the end`)
}

/** A new order (or a shorter list) of rows or columns. The areas of rules, and after a move the ranges of formulas, keep the cells they had. */
function setIds(wb: Workbook, tab: Tab, axis: Axis, next: string[], moved: ReadonlySet<string> = new Set()) {
  const before = tab[axis]
  tab[axis] = next
  for (const [id, rule] of Object.entries(tab.rules ?? {})) {
    const ends = rule.area[axis]
    const kept = ends && keepEnds(before, next, ends, moved)
    if (kept) rule.area = { ...rule.area, [axis]: kept }
    else if (ends) delete tab.rules![id]
  }
  if (!moved.size) return
  const key = axis === "rows" ? "row" : "col"
  const fix = (n: Node, home: string): Node => {
    if (n.t !== "range") return n
    if (n.a.t !== "ref" || n.b.t !== "ref" || (n.a.tab ?? home) !== tab.id) return n
    const kept = keepEnds(before, next, [n.a[key], n.b[key]], moved)
    return kept ? { ...n, a: { ...n.a, [key]: kept[0] }, b: { ...n.b, [key]: kept[1] } } : n
  }
  for (const host of Object.values(wb.tabs))
    for (const cell of Object.values(host.cells)) if (cell.f?.includes(":")) cell.f = printCanonical(mapNode(parseFormula(cell.f, "en"), (n) => n, (n) => fix(n, host.id)))
}

/** Formula text with references to the row it lived on pointed at the row it moved to (sort). */
const moveSameRow = (f: string, from: string, to: string) =>
  printCanonical(mapNode(parseFormula(f, "en"), (n) => (n.t === "ref" && n.row === from ? { ...n, row: to } : n)))

function insert(ctx: Ctx, tab: Tab, axis: Axis, at: number, count: number) {
  const list = tab[axis]
  if (at > list.length + 1) fail(`position ${at} is past the end`)
  const next = uniqueIds(list, ctx.gen)
  const ids = Array.from({ length: count }, next)
  list.splice(at - 1, 0, ...ids)
}

function remove(wb: Workbook, tab: Tab, axis: Axis, at: number, count: number) {
  const gone = new Set(tab[axis].slice(at - 1, at - 1 + count))
  setIds(wb, tab, axis, tab[axis].filter((id) => !gone.has(id)))
  for (const k of Object.keys(tab.cells)) {
    const [rowId, colId] = k.split(":") as [string, string]
    if (gone.has(axis === "rows" ? rowId : colId)) delete tab.cells[k]
  }
}

/** Apply a batch to a copy. The result lists the formulas it wrote that ended in an error. */
export function applyOps(source: Workbook, ops: readonly SheetOp[], o: OpsOptions = {}): OpsResult {
  const wb = structuredClone(source)
  const ctx: Ctx = { wb, gen: o.idGen ?? randomId, written: [] }
  for (const op of ops) (OPS[op.op] as (c: Ctx, op: SheetOp) => void)(ctx, op)
  checkLimits(wb)
  const engine = new Engine(wb, { ...(o.seed !== undefined ? { seed: o.seed } : {}), ...(o.now !== undefined ? { now: o.now } : {}) })
  const errors: OpsResult["errors"] = []
  for (const { tab, row, col } of ctx.written) {
    if (!wb.tabs[tab.id] || tab.cells[cellKey(row, col)]?.f === undefined) continue
    const v = engine.value(tab.id, row, col)
    const r = positionOf(tab.rows, row), c = positionOf(tab.cols, col)
    if (isError(v) && r >= 0 && c >= 0) errors.push({ cell: `${tab.name}!${a1Of(r, c)}`, error: v.error })
  }
  return { workbook: wb, errors }
}
