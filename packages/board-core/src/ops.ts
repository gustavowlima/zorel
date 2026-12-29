import type { BoardOp } from "@zorel/contracts/board"
import { type AliasMap, aliasesOf, assignAlias } from "./aliases"
import { type Command, diffBoards } from "./commands"
import { ALIGN_LAYOUTS, alignTargets } from "./align"
import { ARROW_DEFAULTS, FONT_PX, FONT_PX_MAX, FONT_PX_MIN, NEW_ARROW, NEW_COLOR, NEW_STYLE, NOTE_SIZES, SHAPE_OF_TYPE } from "./defaults"
import { type EnumField, type EnumValue, type NoteSize, type ShapeKind, isEnum, listOf } from "./enums"
import { center, SIZES } from "./geometry"
import { isLocked } from "./lock"
import { readRef } from "./ref"
import { arrange } from "./layout"
import { canonicalColor, COLORS } from "./palette"
import { place, type Where } from "./placement"
import { applyStyle, type StylePatch, unsupportedBy } from "./style"
import type { ArrowEnd, Board, BoardElement, ElementStyle, Rect } from "./types"

export const MAX_BATCH = 500

export interface OpError { index: number; code: "batch_too_large" | "unknown_alias" | "bad_target" | "unknown_color" | "bad_op"; message: string }
export type OpsResult =
  | { ok: true; board: Board; command: Command; created: Created[]; /** What goes to the front or the back, in order: the stack is the document's, not the scene's. */ stack: Stacked[] }
  | { ok: false; error: OpError }

export interface Created { alias: string; id: string; key?: string }
export interface Stacked { id: string; where: "front" | "back" }

class Fail extends Error {
  constructor(readonly code: OpError["code"], message: string) { super(message) }
}

const ADD_TYPE = { note: "note", text: "text", shape: "rect", frame: "frame" } as const

/** One batch in progress: elements are replaced, never mutated, and aliases are fixed at the batch start (plus the new ones). */
class Draft {
  els: BoardElement[]
  readonly aliases: AliasMap
  readonly created: Created[] = []
  readonly stack: Stacked[] = []
  private readonly keys = new Map<string, string>() // the caller's names for what this batch adds
  constructor(readonly base: Board, readonly newId: () => string) {
    this.els = [...base.elements]
    this.aliases = aliasesOf(base)
  }
  get board(): Board { return { ...this.base, elements: this.els } }
  find(id: string): BoardElement | undefined { return this.els.find((e) => e.id === id) }
  ref(alias: string): BoardElement {
    const el = this.find(this.keys.get(alias) ?? this.aliases.toId.get(alias) ?? "")
    if (!el) throw new Fail("unknown_alias", `no element ${alias}`)
    return el
  }
  put(el: BoardElement): void { this.els = this.els.map((e) => (e.id === el.id ? el : e)) }
  add(el: BoardElement, key?: string): void {
    if (key !== undefined && /^[a-z]\d+$/.test(key)) throw new Fail("bad_op", `key ${key} looks like an alias; use another name`)
    if (key !== undefined && this.keys.has(key)) throw new Fail("bad_op", `key ${key} is used twice`)
    this.els = [...this.els, el]
    if (key !== undefined) this.keys.set(key, el.id)
    this.created.push({ alias: assignAlias(this.aliases, el), id: el.id, ...(key !== undefined ? { key } : {}) })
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

export const MIN_SIZE = 8
export const MAX_SIZE = 20_000
const MAX_AT = 1_000_000
const clampSize = (v: number): number => Math.max(MIN_SIZE, Math.min(MAX_SIZE, v))

/** The place an op names in board coordinates; undefined when it names none. */
const spotOf = (op: { x?: number; y?: number }): { x: number; y: number } | undefined => {
  if (op.x === undefined && op.y === undefined) return undefined
  if (op.x === undefined || op.y === undefined) throw new Fail("bad_op", "x and y come together")
  if (Math.max(Math.abs(op.x), Math.abs(op.y)) > MAX_AT) throw new Fail("bad_op", `x and y go from -${MAX_AT} to ${MAX_AT}`)
  return { x: op.x, y: op.y }
}
/** The smallest frame under the middle of `r`: what an element put at an exact place belongs to. */
const frameUnder = (d: Draft, r: Rect): string | null => {
  const c = center(r)
  const under = d.els.filter((f) => f.type === "frame" && c.x >= f.x && c.x <= f.x + f.w && c.y >= f.y && c.y <= f.y + f.h)
  return under.sort((a, b) => a.w * a.h - b.w * b.h)[0]?.id ?? null
}
const shapeArg = (type: string, v: string): { type: BoardElement["type"]; shape?: ShapeKind } => {
  const kind = enumArg("shape", "shape", v)
  return kind === "rect" ? { type: "rect" } : { type: type as BoardElement["type"], shape: kind }
}

/** The size a loose text needs, estimated from its letters (the screen measures, a server can't): one line up to 640 wide, or wrapped to `w`. */
const textSize = (op: { text: string; w?: number; fontPx?: number; fontSize?: string; weight?: string; bold?: boolean }): { w: number; h: number } => {
  const px = op.fontPx ?? FONT_PX[op.fontSize as keyof typeof FONT_PX] ?? FONT_PX.m
  const char = px * (op.bold || op.weight === "bold" ? 0.6 : 0.55), pad = 16
  const lines = op.text.split("\n").map((l) => l.length * char)
  const w = op.w ?? Math.min(640, Math.ceil(Math.max(...lines)) + pad)
  const rows = lines.reduce((n, l) => n + Math.max(1, Math.ceil(l / Math.max(1, w - pad))), 0)
  return { w: clampSize(w), h: clampSize(Math.ceil(rows * (px + 4)) + pad) }
}

type LineOp = { route?: string; via?: ReadonlyArray<{ x: number; y: number }>; labelAt?: number; fromSide?: string; toSide?: string }
/** The parts of an arrow's line an op names: its corners, where its label sits and the side each end leaves from. */
const withLine = (el: BoardElement, op: LineOp): BoardElement => {
  let next = { ...el }
  if (op.route !== undefined && op.route !== "elbow") delete next.via
  if (op.via) {
    delete next.via
    if (op.via.length && next.route !== "elbow") throw new Fail("bad_op", "via needs route elbow")
    if (op.via.length) next.via = op.via.flatMap((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100])
  }
  if (op.labelAt !== undefined) {
    if (!(op.labelAt >= 0 && op.labelAt <= 1)) throw new Fail("bad_op", `labelAt must be a number from 0 to 1 (got ${op.labelAt})`)
    next.labelAt = op.labelAt
  }
  for (const [arg, key] of [["fromSide", "from"], ["toSide", "to"]] as const) {
    if (op[arg] === undefined) continue
    const end = next[key]
    if (!end || !("shape" in end)) throw new Fail("bad_op", `${arg} needs an end tied to an element`)
    next = { ...next, [key]: { ...end, side: enumArg("side", arg, op[arg]) } }
  }
  return next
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
    const fit = type === "text" ? textSize(op) : base
    const size = { w: op.w === undefined ? fit.w : clampSize(op.w), h: op.h === undefined ? fit.h : clampSize(op.h) }
    const spot = spotOf(op)
    if (spot && op.at) throw new Fail("bad_op", "use x and y, or place and target, not both")
    const p = spot ? { ...spot, frameId: type === "frame" ? null : frameUnder(d, { ...spot, ...size }), growFrame: undefined } : place(d.board, size, op.at && d.where(op.at))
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
    d.add(restyle(d, applyStyle(el, NEW_STYLE[type] ?? {}), styleOf(op)), op.key)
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
      el = withLine(el, op)
      if (op.label !== undefined) el = { ...el, text: op.label }
    } else if (op.route !== undefined || op.startHead !== undefined || op.endHead !== undefined || op.bend !== undefined || op.label !== undefined || op.via || op.labelAt !== undefined || op.fromSide !== undefined || op.toSide !== undefined) throw new Fail("bad_op", `${op.id} is not a connector`)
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
    if (op.order !== undefined) {
      if (op.order !== "front" && op.order !== "back") throw new Fail("bad_op", `order must be front or back, got ${op.order}`)
      d.stack.push({ id: el.id, where: op.order })
    }
    if (op.locked !== undefined) el = { ...el, locked: enumArg("locked", "locked", op.locked) }
    if (op.group !== undefined) {
      const gid = op.group === "new" ? d.newId() : d.ref(op.group).groupId
      if (!gid) throw new Fail("bad_target", `${op.group} is not in a group`)
      el = { ...el, groupId: gid }
    }
    const spot = spotOf(op)
    if (spot || op.w !== undefined || op.h !== undefined) {
      if (el.type === "arrow") throw new Fail("bad_target", "an arrow follows its shapes")
      if (el.type === "freehand" && (op.w !== undefined || op.h !== undefined)) throw new Fail("bad_op", `${op.id} is a drawing: it moves, but keeps its size`)
      el = { ...el, w: op.w === undefined ? el.w : clampSize(op.w), h: op.h === undefined ? el.h : clampSize(op.h) }
    }
    d.put(restyle(d, { ...el, text: op.text ?? el.text }, patch))
    if (!spot) return
    d.shift(d.find(el.id)!, spot.x, spot.y) // a frame takes what is in it along
    const moved = d.find(el.id)!
    if (moved.type !== "frame") d.put({ ...moved, frameId: frameUnder(d, moved) })
  },
  connect(d, op) {
    const end = (at: string | { x: number; y: number }): ArrowEnd => {
      if (typeof at !== "string") return { x: at.x, y: at.y }
      const el = d.ref(at)
      if (el.type === "arrow") throw new Fail("bad_target", "an arrow joins elements or points, not another arrow")
      return { shape: el.id, side: "auto" }
    }
    const [from, to] = [end(op.from), end(op.to)]
    if (JSON.stringify(from) === JSON.stringify(to)) throw new Fail("bad_target", "an arrow needs two different ends")
    const arrow: BoardElement = {
      id: d.newId(), type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" },
      text: op.label ?? "", from, to
    }
    const route = enumArg("route", "route", op.route ?? NEW_ARROW.route)
    const endHead = enumArg("endHead", "endHead", op.endHead ?? NEW_ARROW.endHead)
    const startHead = op.startHead === undefined ? "none" : enumArg("startHead", "startHead", op.startHead)
    const withHeads = { ...arrow, route, startHead, endHead } as BoardElement
    // Defaults are not stored: the same fields an arrow has by absence are dropped here so the board stays canonical.
    const { route: r0, startHead: s0, endHead: e0, ...clean } = withHeads
    const kept: BoardElement = { ...clean, ...(r0 !== "straight" ? { route: r0 } : {}), ...(s0 !== "none" ? { startHead: s0 } : {}), ...(e0 !== "open" ? { endHead: e0 } : {}) }
    d.add(restyle(d, withLine(op.bend === undefined ? kept : withBend(kept, op.bend), op), styleOf(op)))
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
  return { ok: true, board: d.board, command: diffBoards("agent batch", board, d.board), created: d.created, stack: d.stack }
}
