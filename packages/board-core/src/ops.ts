import type { BoardOp } from "@zorel/contracts/board"
import { type AliasMap, aliasesOf, assignAlias } from "./aliases.ts"
import { type Command, diffBoards } from "./commands.ts"
import { ALIGN_LAYOUTS, alignTargets } from "./align.ts"
import { ARROW_DEFAULTS, FONT_PX_MAX, FONT_PX_MIN, NEW_ARROW, NEW_COLOR, NEW_STYLE, NOTE_SIZES, SHAPE_OF_TYPE } from "./defaults.ts"
import { type EnumField, type EnumValue, type NoteSize, type ShapeKind, isEnum, listOf } from "./enums.ts"
import { SIZES } from "./geometry.ts"
import { isLocked } from "./lock.ts"
import { readRef } from "./ref.ts"
import { arrange } from "./layout.ts"
import { canonicalColor, COLORS } from "./palette.ts"
import { place, type Where } from "./placement.ts"
import { applyStyle, type StylePatch, unsupportedBy } from "./style.ts"
import type { Board, BoardElement, ElementStyle } from "./types.ts"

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

/** A colour value: a palette id or a custom "#rrggbb" (3-digit and uppercase are normalised). */
const color = (c: string): string => {
  const v = canonicalColor(c)
  if (v === null || (!v.startsWith("#") && !(v in COLORS))) throw new Fail("unknown_color", `unknown color ${c}; use a palette id (${Object.keys(COLORS).join(", ")}) or #rrggbb`)
  return v
}

const enumArg = <F extends EnumField>(field: F, name: string, v: string): EnumValue<F> => {
  if (!isEnum(field, v)) throw new Fail("bad_op", `${name} must be one of ${listOf(field)}, got ${v}`)
  return v
}

type StyleOp = { color?: string; fill?: string; stroke?: string; strokeWidth?: string; strokeStyle?: string; corner?: string; fontSize?: string; align?: string; bold?: boolean; font?: string; weight?: string; textColor?: string; fontPx?: number }
/** Op argument -> style field, with its validator: one table for add and update. */
const STYLE_ARGS: ReadonlyArray<[keyof StyleOp, keyof ElementStyle, (v: never) => unknown]> = [
  ["color", "color", color],
  ["stroke", "stroke", (v: string) => (v === "auto" ? v : color(v))],
  ["fill", "fill", (v: string) => enumArg("fill", "fill", v)],
  ["strokeWidth", "strokeWidth", (v: string) => enumArg("strokeWidth", "strokeWidth", v)],
  ["strokeStyle", "strokeStyle", (v: string) => enumArg("strokeStyle", "strokeStyle", v)],
  ["corner", "corner", (v: string) => enumArg("corner", "corner", v)],
  ["fontSize", "fontSize", (v: string) => enumArg("fontSize", "fontSize", v)],
  ["align", "textAlign", (v: string) => enumArg("textAlign", "align", v)],
  ["font", "font", (v: string) => enumArg("font", "font", v)],
  ["weight", "weight", (v: string) => enumArg("weight", "weight", v)],
  ["textColor", "textColor", (v: string) => (v === "auto" ? v : color(v))],
  ["fontPx", "fontPx", (v: number) => {
    if (!Number.isInteger(v) || v < FONT_PX_MIN || v > FONT_PX_MAX) throw new Fail("bad_op", `fontPx must be a whole number from ${FONT_PX_MIN} to ${FONT_PX_MAX}, got ${v}`)
    return v
  }]
]

const styleOf = (op: StyleOp): StylePatch => {
  const patch: Record<string, unknown> = {}
  for (const [arg, key, check] of STYLE_ARGS) if (op[arg] !== undefined) patch[key] = (check as (v: unknown) => unknown)(op[arg])
  // `bold` is the short form of weight (an explicit weight wins): true = bold, false = back to the type's own weight.
  if (op.bold !== undefined && op.weight === undefined) patch.weight = op.bold ? "bold" : undefined
  return patch as StylePatch
}

const ARG_OF: Readonly<Record<string, string>> = { textAlign: "align" }

/** Applies a style patch, refusing fields the element does not honour (an agent should hear it, not get a silent no-op). */
const restyle = (d: Draft, el: BoardElement, patch: StylePatch): BoardElement => {
  const bad = unsupportedBy(el.type, patch)
  if (bad.length) throw new Fail("bad_op", `${d.aliases.toAlias.get(el.id) ?? el.id} (${el.type}) has no ${bad.map((k) => ARG_OF[k] ?? k).join(", ")}`)
  return applyStyle(el, patch)
}

const editable = (d: Draft, alias: string): BoardElement => {
  const el = d.ref(alias)
  if (isLocked(el, { elements: d.els })) throw new Fail("bad_target", `${alias} is locked`)
  return el
}

const clampSize = (v: number): number => Math.max(24, Math.min(2000, v))
const shapeArg = (type: string, v: string): { type: BoardElement["type"]; shape?: ShapeKind } => {
  const kind = enumArg("shape", "shape", v)
  return kind === "rect" ? { type: "rect" } : { type: type as BoardElement["type"], shape: kind }
}

const LAYOUT_NAMES = ["grid", "tree", "flow", "columns", ...ALIGN_LAYOUTS]

/** The arrow with `bend` set (0..1); the default 0.5 is stored as absence, like every default. */
const withBend = (el: BoardElement, bend: number): BoardElement => {
  if (!(bend >= 0 && bend <= 1)) throw new Fail("bad_op", `bend must be a number from 0 to 1 (got ${bend})`)
  const rest = { ...el }
  delete rest.bend
  delete rest.via // a new bend asks for the automatic route
  return bend === ARROW_DEFAULTS.bend ? rest : { ...rest, bend }
}

const HANDLERS: { [K in BoardOp["op"]]: Handler<K> } = {
  add(d, op) {
    const type = ADD_TYPE[op.type]
    if (op.shape !== undefined && op.type !== "shape") throw new Fail("bad_op", "shape only applies to type shape")
    if (op.noteSize !== undefined && op.type !== "note") throw new Fail("bad_op", "noteSize only applies to type note")
    const noteSize: NoteSize | undefined = op.noteSize === undefined ? undefined : enumArg("noteSize", "noteSize", op.noteSize)
    const preset = noteSize && NOTE_SIZES[noteSize]
    const base = preset ?? SIZES[type]!
    const size = { w: op.w === undefined ? base.w : clampSize(op.w), h: op.h === undefined ? base.h : clampSize(op.h) }
    const p = place(d.board, size, op.at && d.where(op.at))
    d.grow(p.growFrame)
    const shaped = op.shape === undefined ? { type } : shapeArg(type, op.shape)
    const el: BoardElement = {
      id: d.newId(), type: shaped.type, x: p.x, y: p.y, w: size.w, h: size.h, rotation: 0, frameId: p.frameId,
      style: { color: NEW_COLOR[type] ?? "default" }, text: op.text
    }
    if (shaped.shape) el.shape = shaped.shape
    if (noteSize && noteSize !== "card") el.noteSize = noteSize
    if (op.author) {
      if (op.type !== "note") throw new Fail("bad_op", "author only applies to type note")
      el.author = op.author
    }
    d.add(restyle(d, applyStyle(el, NEW_STYLE[type] ?? {}), styleOf(op)))
  },
  embed(d, op) {
    const size = { w: op.w === undefined ? SIZES.embed!.w : clampSize(op.w), h: op.h === undefined ? SIZES.embed!.h : clampSize(op.h) }
    const ref = readRef(op.ref)
    if (!ref) throw new Fail("bad_op", "embed needs a valid ref")
    const p = place(d.board, size, op.at && d.where(op.at))
    d.grow(p.growFrame)
    d.add({ id: d.newId(), type: "embed", x: p.x, y: p.y, w: size.w, h: size.h, rotation: 0, frameId: p.frameId, style: { color: "default" }, text: "", ref })
  },
  update(d, op) {
    let el = editable(d, op.id)
    const patch = styleOf(op)
    if (el.type === "arrow") {
      for (const f of ["route", "startHead", "endHead"] as const) {
        if (op[f] === undefined) continue
        const { [f]: old, ...rest } = el
        void old
        const v = enumArg(f, f, op[f]!)
        el = v === ARROW_DEFAULTS[f] ? rest : { ...rest, [f]: v }
      }
      if (op.bend !== undefined) el = withBend(el, op.bend)
      if (op.label !== undefined) el = { ...el, text: op.label }
    } else if (op.route !== undefined || op.startHead !== undefined || op.endHead !== undefined || op.bend !== undefined || op.label !== undefined) throw new Fail("bad_op", `${op.id} is not a connector`)
    if (op.shape !== undefined) {
      if (!(el.type in SHAPE_OF_TYPE)) throw new Fail("bad_op", `${op.id} (${el.type}) is not a shape`)
      const { shape, ...rest } = el
      void shape
      el = { ...rest, ...shapeArg("rect", op.shape) }
    }
    if (op.noteSize !== undefined) {
      if (el.type !== "note") throw new Fail("bad_op", `${op.id} is not a note`)
      const next = enumArg("noteSize", "noteSize", op.noteSize)
      const { noteSize: old, ...rest } = el
      void old
      el = { ...rest, ...NOTE_SIZES[next], ...(next === "card" ? {} : { noteSize: next }) }
    }
    if (op.author !== undefined) {
      if (el.type !== "note") throw new Fail("bad_op", `${op.id} is not a note`)
      const { author: old, ...rest } = el
      void old
      el = op.author ? { ...rest, author: op.author } : rest // "" removes the author line
    }
    if (op.locked !== undefined) el = { ...el, locked: enumArg("locked", "locked", op.locked) }
    if (op.group !== undefined) {
      const gid = op.group === "new" ? d.newId() : d.ref(op.group).groupId
      if (!gid) throw new Fail("bad_target", `${op.group} is not in a group`)
      el = { ...el, groupId: gid }
    }
    d.put(restyle(d, { ...el, text: op.text ?? el.text }, patch))
  },
  connect(d, op) {
    const a = d.ref(op.from), b = d.ref(op.to)
    if (a.id === b.id || a.type === "arrow" || b.type === "arrow") throw new Fail("bad_target", "an arrow joins two different shapes")
    const side = (v: string | undefined) => (v === undefined ? "auto" : (enumArg("side", "side", v)))
    const arrow: BoardElement = {
      id: d.newId(), type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" },
      text: op.label ?? "", from: { shape: a.id, side: side(op.fromSide) }, to: { shape: b.id, side: side(op.toSide) }
    }
    const route = enumArg("route", "route", op.route ?? NEW_ARROW.route)
    const endHead = enumArg("endHead", "endHead", op.endHead ?? NEW_ARROW.endHead)
    const startHead = op.startHead === undefined ? "none" : enumArg("startHead", "startHead", op.startHead)
    const withHeads = { ...arrow, route, startHead, endHead } as BoardElement
    // Defaults are not stored: the same fields an arrow has by absence are dropped here so the board stays canonical.
    const { route: r0, startHead: s0, endHead: e0, ...clean } = withHeads
    const kept: BoardElement = { ...clean, ...(r0 !== "straight" ? { route: r0 } : {}), ...(s0 !== "none" ? { startHead: s0 } : {}), ...(e0 !== "open" ? { endHead: e0 } : {}) }
    d.add(restyle(d, op.bend === undefined ? kept : withBend(kept, op.bend), styleOf(op)))
  },
  move(d, op) {
    const el = editable(d, op.id)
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
    if (!LAYOUT_NAMES.includes(op.layout)) throw new Fail("bad_op", `layout must be one of ${LAYOUT_NAMES.join("|")}, got ${op.layout}`)
    const els = op.ids.map((a) => editable(d, a)).filter((e) => e.type !== "arrow")
    const ids = new Set(els.map((e) => e.id))
    const edges = d.els.flatMap((e) => (e.type === "arrow" && e.from && e.to && "shape" in e.from && "shape" in e.to ? [[e.from.shape, e.to.shape] as const] : []))
    const targets = ALIGN_LAYOUTS.includes(op.layout) ? alignTargets(els, op.layout, { elements: d.els }) : arrange(els, edges, op.layout as "grid")
    for (const [id, p] of targets) d.shift(d.find(id)!, p.x, p.y, ids)
  },
  delete(d, op) {
    d.remove(new Set(op.ids.map((a) => editable(d, a).id)))
  },
  group(d, op) {
    const els = op.ids.map((a) => editable(d, a))
    if (els.length < 2 || els.some((e) => e.type === "arrow")) throw new Fail("bad_op", "group needs two or more shapes")
    const taken = els.find((e) => e.groupId)
    if (taken) throw new Fail("bad_target", `${d.aliases.toAlias.get(taken.id)} is already grouped; ungroup first`)
    const groupId = d.newId()
    for (const e of els) d.put({ ...e, groupId })
  },
  ungroup(d, op) {
    const groups = new Set(op.ids.map((a) => d.ref(a).groupId).filter((g): g is string => !!g))
    for (const e of d.els) if (e.groupId && groups.has(e.groupId)) { const { groupId, ...rest } = e; void groupId; d.put(rest) }
  },
  lock(d, op) {
    const mode = enumArg("locked", "mode", op.mode)
    for (const a of op.ids) d.put({ ...editable(d, a), locked: mode })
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
