import type { BoardOp } from "@zorel/contracts/board"
import { type AliasMap, aliasesOf, assignAlias } from "./aliases.ts"
import { type Command, diffBoards } from "./commands.ts"
import { SIZES } from "./geometry.ts"
import { arrange } from "./layout.ts"
import { place, type Where } from "./placement.ts"
import { type Board, type BoardElement, COLORS } from "./types.ts"

export const MAX_BATCH = 100

export interface OpError { index: number; code: "batch_too_large" | "unknown_alias" | "bad_target" | "unknown_color" | "bad_op"; message: string }
export type OpsResult =
  | { ok: true; board: Board; command: Command; created: Array<{ alias: string; id: string }> }
  | { ok: false; error: OpError }

class Fail extends Error {
  constructor(readonly code: OpError["code"], message: string) { super(message) }
}

const ADD_TYPE = { note: "note", text: "text", shape: "rect", frame: "frame" } as const

/** One batch in progress: elements are replaced, never mutated, and aliases are fixed at the batch start (plus the new ones). */
class Draft {
  els: BoardElement[]
  readonly aliases: AliasMap
  readonly created: Array<{ alias: string; id: string }> = []
  constructor(readonly base: Board, readonly newId: () => string) {
    this.els = [...base.elements]
    this.aliases = aliasesOf(base)
  }
  get board(): Board { return { ...this.base, elements: this.els } }
  find(id: string): BoardElement | undefined { return this.els.find((e) => e.id === id) }
  ref(alias: string): BoardElement {
    const el = this.find(this.aliases.toId.get(alias) ?? "")
    if (!el) throw new Fail("unknown_alias", `no element ${alias}`)
    return el
  }
  put(el: BoardElement): void { this.els = this.els.map((e) => (e.id === el.id ? el : e)) }
  add(el: BoardElement): void {
    this.els = [...this.els, el]
    this.created.push({ alias: assignAlias(this.aliases, el), id: el.id })
  }
  remove(ids: ReadonlySet<string>): void {
    this.els = this.els
      .filter((e) => !ids.has(e.id) && !(e.type === "arrow" && [e.from, e.to].some((end) => end && "shape" in end && ids.has(end.shape))))
      .map((e) => (e.frameId && ids.has(e.frameId) ? { ...e, frameId: null } : e))
  }
  /** Moves an element (a frame takes its children along, unless they move on their own). */
  shift(el: BoardElement, x: number, y: number, skip: ReadonlySet<string> = new Set()): void {
    const dx = x - el.x, dy = y - el.y
    this.put({ ...el, x, y })
    if (el.type === "frame") for (const k of this.els) if (k.frameId === el.id && !skip.has(k.id)) this.put({ ...k, x: k.x + dx, y: k.y + dy })
  }
  where(at: { place: "near" | "inside" | "below"; target: string }): Where {
    const target = this.ref(at.target)
    if (at.place === "inside" && target.type !== "frame") throw new Fail("bad_target", `${at.target} is not a frame`)
    return { place: at.place, target }
  }
  grow(g: { id: string; h: number } | undefined): void {
    const f = g && this.find(g.id)
    if (f && g) this.put({ ...f, h: g.h })
  }
}

type Handler<K extends BoardOp["op"]> = (d: Draft, op: Extract<BoardOp, { op: K }>) => void

const color = (c: string): string => {
  if (!(c in COLORS)) throw new Fail("unknown_color", `unknown color ${c}`)
  return c
}

const HANDLERS: { [K in BoardOp["op"]]: Handler<K> } = {
  add(d, op) {
    const type = ADD_TYPE[op.type]
    const size = SIZES[type]!
    const p = place(d.board, size, op.at && d.where(op.at))
    d.grow(p.growFrame)
    d.add({
      id: d.newId(), type, x: p.x, y: p.y, w: size.w, h: size.h, rotation: 0, frameId: p.frameId,
      style: { color: type === "note" ? "yellow" : "default" }, text: op.text
    })
  },
  update(d, op) {
    const el = d.ref(op.id)
    d.put({ ...el, text: op.text ?? el.text, style: { color: op.color === undefined ? el.style.color : color(op.color) } })
  },
  connect(d, op) {
    const a = d.ref(op.from), b = d.ref(op.to)
    if (a.id === b.id || a.type === "arrow" || b.type === "arrow") throw new Fail("bad_target", "an arrow joins two different shapes")
    d.add({
      id: d.newId(), type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" },
      text: op.label ?? "", from: { shape: a.id, side: "auto" }, to: { shape: b.id, side: "auto" }
    })
  },
  move(d, op) {
    const el = d.ref(op.id)
    if (el.type === "arrow") throw new Fail("bad_target", "an arrow follows its shapes")
    const where = d.where(op.at)
    if (where.target.id === el.id) throw new Fail("bad_target", "cannot move an element onto itself")
    const rest = { ...d.board, elements: d.els.filter((e) => e.id !== el.id) }
    const p = place(rest, el, where)
    d.grow(p.growFrame)
    d.shift(el, p.x, p.y)
    d.put({ ...d.find(el.id)!, frameId: p.frameId })
  },
  arrange(d, op) {
    const els = op.ids.map((a) => d.ref(a)).filter((e) => e.type !== "arrow")
    const ids = new Set(els.map((e) => e.id))
    const edges = d.els.flatMap((e) => (e.type === "arrow" && e.from && e.to && "shape" in e.from && "shape" in e.to ? [[e.from.shape, e.to.shape] as const] : []))
    for (const [id, p] of arrange(els, edges, op.layout)) d.shift(d.find(id)!, p.x, p.y, ids)
  },
  delete(d, op) {
    d.remove(new Set(op.ids.map((a) => d.ref(a).id)))
  }
}

/** Applies a batch atomically: any error leaves the board untouched. The command is one undo unit. */
export const applyOps = (board: Board, ops: ReadonlyArray<BoardOp>, newId: () => string = () => crypto.randomUUID()): OpsResult => {
  if (ops.length > MAX_BATCH) return { ok: false, error: { index: -1, code: "batch_too_large", message: `at most ${MAX_BATCH} operations per batch` } }
  const d = new Draft(board, newId)
  for (const [index, op] of ops.entries()) {
    try {
      const run = HANDLERS[op.op] as Handler<typeof op.op> | undefined
      if (!run) throw new Fail("bad_op", `unknown operation ${op.op}`)
      run(d, op as never)
    } catch (e) {
      if (e instanceof Fail) return { ok: false, error: { index, code: e.code, message: e.message } }
      throw e
    }
  }
  return { ok: true, board: d.board, command: diffBoards("agent batch", board, d.board), created: d.created }
}
