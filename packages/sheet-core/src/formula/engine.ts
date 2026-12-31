// Evaluator with a dependency graph and lazy recompute. Pure: it reads a Workbook and never writes it.
// Contract with the caller: after changing a cell call touch(); after changing rows, cols or tabs call reset().
import { compare, toNum, toStr } from "./coerce"
import type { Node, RefNode } from "./ast"
import { FUNCTIONS, LAZY_FUNCTIONS } from "./functions/index"
import { isMatrix, type Arg, type FnCtx, type Matrix } from "./functions/helpers"
import { parseFormula } from "./parser"
import { cellKey, err, FormulaError, isError, LIMITS, SheetError, type Tab, type Value, type Workbook } from "../types"

export type EngineOptions = {
  /** Volatile functions are seeded: same seed + same cell = same RAND on every client. Use the version id. */
  seed?: string
  /** Epoch ms used by NOW and TODAY (both in UTC, on the server and in the page); the moment the engine was made by default. */
  now?: number
}

type RangeRead = { reader: string; tab: string; r1: number; r2: number; c1: number; c2: number }
type Host = { tab: Tab; key: string; rand: () => number }

/** mulberry32 over an FNV-1a hash of the text. */
function seeded(text: string): () => number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ARITH: Record<string, (a: number, b: number) => number> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => (b === 0 ? fail("#DIV/0!") : a / b),
  "^": (a, b) => (Number.isFinite(a ** b) ? a ** b : fail("#NUM!"))
}
const COMPARE: Record<string, (d: number) => boolean> = {
  "=": (d) => d === 0, "<>": (d) => d !== 0, "<": (d) => d < 0, ">": (d) => d > 0, "<=": (d) => d <= 0, ">=": (d) => d >= 0
}
function fail(code: ConstructorParameters<typeof FormulaError>[0]): never {
  throw new FormulaError(code)
}

export class Engine {
  private cache = new Map<string, Value>()
  private compiled = new Map<string, Node>()
  private readers = new Map<string, Set<string>>() // cell key -> formula cells that read it
  private rangeReads: RangeRead[] = []
  private rowIndex = new Map<string, Map<string, number>>()
  private colIndex = new Map<string, Map<string, number>>()
  private stack = new Set<string>()
  private steps = 0
  private readonly now: number

  constructor(readonly wb: Workbook, private readonly o: EngineOptions = {}) {
    this.now = o.now ?? Date.now()
  }

  /** Structure changed (rows, cols, tabs): forget everything. */
  reset() {
    this.cache.clear()
    this.readers.clear()
    this.rangeReads = []
    this.rowIndex.clear()
    this.colIndex.clear()
  }

  /** One cell changed: drop it and everything that read it. */
  touch(tabId: string, rowId: string, colId: string) {
    const tab = this.wb.tabs[tabId]
    const first = this.key(tabId, cellKey(rowId, colId))
    const dirty = [first]
    const r = tab?.rows.indexOf(rowId) ?? -1, c = tab?.cols.indexOf(colId) ?? -1
    for (const read of this.rangeReads) {
      if (read.tab === tabId && r >= read.r1 && r <= read.r2 && c >= read.c1 && c <= read.c2) dirty.push(read.reader)
    }
    while (dirty.length) {
      const k = dirty.pop()!
      if (!this.cache.delete(k) && k !== first) continue
      for (const reader of this.readers.get(k) ?? []) dirty.push(reader)
      for (const read of this.rangeReads) if (read.tab === k.split("|")[0] && this.inRange(read, k)) dirty.push(read.reader)
    }
  }

  /** The computed value of a cell (an error value when the formula fails). */
  value(tabId: string, rowId: string, colId: string): Value {
    const tab = this.wb.tabs[tabId]
    if (!tab) return err("#REF!")
    this.steps = 0
    return this.cellValue(tab, rowId, colId, undefined)
  }

  private key = (tabId: string, k: string) => `${tabId}|${k}`
  private inRange(read: RangeRead, k: string) {
    const [tabId, ids] = k.split("|") as [string, string]
    const [rowId, colId] = ids.split(":") as [string, string]
    const r = this.indexOf(tabId, "rows", rowId), c = this.indexOf(tabId, "cols", colId)
    return r >= read.r1 && r <= read.r2 && c >= read.c1 && c <= read.c2
  }
  private indexOf(tabId: string, axis: "rows" | "cols", id: string): number {
    const store = axis === "rows" ? this.rowIndex : this.colIndex
    let map = store.get(tabId)
    if (!map) {
      map = new Map((this.wb.tabs[tabId]?.[axis] ?? []).map((x, i) => [x, i]))
      store.set(tabId, map)
    }
    return map.get(id) ?? -1
  }
  private tick(n = 1) {
    this.steps += n
    if (this.steps > LIMITS.steps) fail("#CALC!")
  }

  private cellValue(tab: Tab, rowId: string, colId: string, reader: string | undefined): Value {
    const k = this.key(tab.id, cellKey(rowId, colId))
    if (reader !== undefined) {
      const set = this.readers.get(k) ?? new Set<string>()
      set.add(reader)
      this.readers.set(k, set)
    }
    const hit = this.cache.get(k)
    if (hit !== undefined) return hit
    const cell = tab.cells[cellKey(rowId, colId)]
    if (cell?.f === undefined) return cell?.v ?? null
    if (this.stack.has(k)) return err("#REF!") // cycle
    if (this.stack.size > LIMITS.chainDepth) return err("#CALC!")
    this.stack.add(k)
    let result: Value
    try {
      const host: Host = { tab, key: k, rand: seeded(`${this.o.seed ?? ""}|${k}`) }
      const out = this.evalNode(this.compile(cell.f), host)
      result = isMatrix(out) ? err("#VALUE!") : (out ?? null)
      if (result === null) result = 0
    } catch (e) {
      if (e instanceof FormulaError) result = err(e.code)
      else if (e instanceof SheetError) result = err("#NAME?")
      else throw e
    } finally {
      this.stack.delete(k)
    }
    this.cache.set(k, result)
    return result
  }

  private compile(f: string): Node {
    let n = this.compiled.get(f)
    if (!n) {
      n = parseFormula(f, "en")
      this.compiled.set(f, n)
    }
    return n
  }

  private refCell(r: RefNode, host: Host): Value {
    const tab = r.tab === undefined ? host.tab : this.wb.tabs[r.tab]
    if (!tab || this.indexOf(tab.id, "rows", r.row) < 0 || this.indexOf(tab.id, "cols", r.col) < 0) return err("#REF!")
    return this.cellValue(tab, r.row, r.col, host.key)
  }

  private range(a: RefNode, b: RefNode, host: Host): Matrix {
    const tab = a.tab === undefined ? host.tab : this.wb.tabs[a.tab]
    if (!tab) return fail("#REF!")
    const [ra, rb] = [this.indexOf(tab.id, "rows", a.row), this.indexOf(tab.id, "rows", b.row)]
    const [ca, cb] = [this.indexOf(tab.id, "cols", a.col), this.indexOf(tab.id, "cols", b.col)]
    if (Math.min(ra, rb, ca, cb) < 0) return fail("#REF!")
    const read: RangeRead = { reader: host.key, tab: tab.id, r1: Math.min(ra, rb), r2: Math.max(ra, rb), c1: Math.min(ca, cb), c2: Math.max(ca, cb) }
    const size = (read.r2 - read.r1 + 1) * (read.c2 - read.c1 + 1)
    if (size > LIMITS.rangeCells) return fail("#CALC!")
    this.tick(size)
    this.rangeReads.push(read)
    const out: Matrix = []
    for (let r = read.r1; r <= read.r2; r++) {
      const row: Value[] = []
      for (let c = read.c1; c <= read.c2; c++) row.push(this.cellValue(tab, tab.rows[r]!, tab.cols[c]!, undefined))
      out.push(row)
    }
    return out
  }

  private scalar(n: Node, host: Host): Value {
    const v = this.evalNode(n, host)
    if (isMatrix(v)) return fail("#VALUE!")
    if (isError(v)) return fail(v.error)
    return v ?? null
  }

  private evalNode(n: Node, host: Host): Arg {
    this.tick()
    switch (n.t) {
      case "num": case "str": case "bool": return n.v
      case "err": return err(n.v)
      case "empty": return null
      case "name": case "a1": return err("#NAME?")
      case "ref": return this.refCell(n, host)
      case "range": return n.a.t === "ref" && n.b.t === "ref" ? this.range(n.a, n.b, host) : err("#REF!")
      case "paren": return this.evalNode(n.x, host)
      case "un": return n.op === "-" ? -toNum(this.scalar(n.x, host)) : toNum(this.scalar(n.x, host))
      case "pct": return toNum(this.scalar(n.x, host)) / 100
      case "bin": {
        const [l, r] = [this.scalar(n.l, host), this.scalar(n.r, host)]
        if (n.op === "&") return toStr(l) + toStr(r)
        if (n.op in COMPARE) return COMPARE[n.op]!(compare(l, r))
        return ARITH[n.op]!(toNum(l), toNum(r))
      }
      case "call": {
        const ctx: FnCtx = { now: this.now, rand: host.rand }
        const lazy = LAZY_FUNCTIONS[n.name]
        if (lazy) return lazy(n.args.map((x) => () => this.evalNode(x, host)), ctx)
        const fn = FUNCTIONS[n.name]
        return fn ? fn(n.args.map((x) => this.evalNode(x, host)), ctx) : err("#NAME?")
      }
    }
  }
}

