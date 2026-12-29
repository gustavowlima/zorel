// Agent tools for boards (zorel_board_read, _look, _add, _update, _connect, _arrange, _delete) (spec 044 Appendix A). Every
// call reads or writes the board's live doc through `BoardAccess`, which the turn carries as `ctx.ports.boards` (the `writable` check lives behind it).
// A write may name the version it read; on a conflict it gets the current outline instead of a silent overwrite.
import { aliasesOf, ALIGN_LAYOUTS, COLORS, FONT_PX_MAX, FONT_PX_MIN, jsonLines, listOf, MAX_BATCH, MAX_SIZE, MIN_SIZE } from "@zorel/board-core"
import { BoardOp } from "@zorel/contracts/board"
import type { ArtifactRef, ResolvedRef } from "@zorel/contracts/refs"
import { Effect, type Scope, Schema } from "effect"
import type * as Y from "yjs"
import { boardPicture, type ThumbOf } from "../artifacts/board-picture"
import { boardAdapter, docVersion, readBoard } from "../artifacts/kinds/board"
import { str, textResult } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"
import { checkEmbeds, embedWords } from "./embeds"
import { endArtifactStep, markWrite, type ToolEffect, ToolRefusal } from "./tool-effects"

/** An open board: its doc and a way to show the agent working. The hold ends with the scope `open` was given. */
export interface OpenBoard {
  readonly doc: Y.Doc
  /** Shows the agent's cursor and highlight on an element before it is written (awareness of the room). */
  present?(target: string, action: string): void
}
export interface BoardAccess {
  /** The board, or why not (not found, view-only). Not allowed answers like not found. */
  open(ctx: TurnToolCtx, artifactId: string, write: boolean): Effect.Effect<OpenBoard, ToolRefusal, Scope.Scope>
  /** The thumbnail of an image on a board, as whoever acts may see it. */
  thumb?(ctx: TurnToolCtx, artifactId: string, width: number): Effect.Effect<Uint8Array | undefined>
}

/** How the agent tools resolve a reference as whoever acts (live/agent-tools.ts backs it with the RefResolver). */
export interface RefsPort {
  resolve(ctx: TurnToolCtx, refs: ReadonlyArray<ArtifactRef>): Effect.Effect<ResolvedRef[]>
}

const LAYOUTS = ["grid", "columns", "flow", "tree", ...ALIGN_LAYOUTS]
const Items = (props: Record<string, unknown>, required: string[]) => ({ type: "array", maxItems: MAX_BATCH, items: { type: "object", properties: props, required } })
const board = { type: "string", description: "The board artifact id." }
const version = { type: "number", description: "The version zorel_board_read gave you; a write against a newer board fails with its outline." }
const where = { place: { type: "string", enum: ["near", "inside", "below"] }, target: { type: "string", description: "An alias from the outline (n1, f2...)." } }
const word = (description: string) => ({ type: "string", description })
const point = { type: "object", properties: { x: { type: "number" }, y: { type: "number" } }, required: ["x", "y"] }
const box = { x: { type: "number", description: "Left edge in board coordinates; with y." }, y: { type: "number", description: "Top edge (y grows down); with x." }, w: { type: "number" }, h: { type: "number" } }

// Style arguments, one table for the schema: the words come from board-core's STYLE_ENUMS so the tool, the editor and the
// validator agree. Values are checked by board-core (a bad one answers `bad_op` with the valid list), not by the JSON schema.
const COLOR = word(`A palette id (${Object.keys(COLORS).join(", ")}) or a custom #rrggbb.`)
const STYLE = {
  color: COLOR,
  fill: word(`${listOf("fill")}. A frame is only tinted by its colour; solid paints its whole background (white: color white, fill solid; arrows and loose texts over it then need a dark colour such as #1f2937, their default is white on the dark canvas).`),
  stroke: word(`Outline colour: a palette id, #rrggbb or auto.`),
  strokeWidth: word(listOf("strokeWidth")),
  strokeStyle: word(`${listOf("strokeStyle")} (none = no outline)`),
  corner: word(`${listOf("corner")} (pill = fully round ends)`),
  fontSize: word(`${listOf("fontSize")} (auto shrinks to fit; fontPx wins when set)`),
  fontPx: { type: "number", description: `Exact text size in px, a whole number from ${FONT_PX_MIN} to ${FONT_PX_MAX}; no shrink to fit.` },
  font: word(`Text family: ${listOf("font")}`),
  weight: word(`Text weight: ${listOf("weight")}`),
  textColor: word(`Text colour: a palette id, #rrggbb or auto (readable on the fill). Notes, text, shapes, frame titles and arrow labels honour font, weight, textColor and fontPx.`),
  align: word(`Text align: ${listOf("textAlign")}`),
  bold: { type: "boolean", description: "Short for weight bold (false = the element's usual weight)." }
}
const SHAPE = word(`With type shape: ${listOf("shape")}`)
const AUTHOR = word("Notes only: the author line shown on the note (a name); empty on update removes it. Leave unset for none.")
const NOTE_SIZE = word(`Notes only: ${listOf("noteSize")}`)
const CONNECTOR = {
  route: word(`${listOf("route")} (default elbow)`),
  startHead: word(`Arrowhead at the start: ${listOf("startHead")}`),
  endHead: word(`Arrowhead at the end: ${listOf("endHead")} (default arrow)`),
  bend: { type: "number", description: "0..1, default 0.5. Elbow: where the middle segment sits between the two ends. Curved: how far the curve bows across the straight line (below 0.5 one way, above the other)." },
  via: { type: "array", maxItems: 16, items: point, description: "Elbow only: the corners the line passes through, in board coordinates, in order; [] goes back to the automatic route." },
  labelAt: { type: "number", description: "Where the label sits along the line, 0..1." },
  fromSide: word(listOf("side")),
  toSide: word(listOf("side"))
}
const END = (what: string) => ({ anyOf: [{ type: "string" }, point], description: `${what}: an alias, or a point { x, y } for a loose end.` })
const LINK = { from: END("Where it starts"), to: END("Where it ends"), label: { type: "string" }, ...CONNECTOR, color: COLOR, strokeWidth: STYLE.strokeWidth, strokeStyle: STYLE.strokeStyle }

export const BOARD_TOOLS = [
  {
    name: "zorel_board_read",
    description: "Read a board as a compact outline: frames with their items, short aliases (n note, f frame, s shape, a arrow, t text, e embed, g group), arrows as `a1: n1 -> n2 elbow \"label\"`, and its version. Styles show only when not default. Filter by frame, text or kind. A long text ends in \"+120 chars\": read it whole with element (its alias). A big board answers with a map of its frames: then read them one by one. Drawings and images are listed, not described. positions adds each element's exact place and size as `@x,y wxh`. format json gives every element whole instead (alias, place, size, style, full text, arrows with sides and corners), one JSON object per line, to compare or copy by script; next is the offset of the following part.",
    inputSchema: { properties: { board, element: word("One element by alias, with its whole text."), frame: { type: "string" }, text: { type: "string" }, kind: { type: "string", enum: ["note", "text", "rect", "ellipse", "diamond", "frame", "freehand", "image", "embed", "arrow"] }, limit: { type: "number" }, positions: { type: "boolean" }, format: { type: "string", enum: ["outline", "json"] }, offset: { type: "number", description: "With json: where to go on from." } }, required: ["board"] },
    writes: false
  },
  {
    name: "zorel_board_look",
    description: "See a board as a picture, the way the person sees it: check spacing, overlaps, crossing arrows and cut texts after you draw. The whole board, or closer: one frame (its alias) or the part at x, y, w, h. An image with no preview (an SVG, or one you may not open) shows as a grey box.",
    inputSchema: { properties: { board, frame: word("A frame's alias (f1)."), ...box, theme: { type: "string", enum: ["dark", "light"], description: "dark (default) is the canvas as the person sees it; light puts it on white." } }, required: ["board"] },
    writes: false
  },
  {
    name: "zorel_board_add",
    description: `Add notes, text, shapes or frames. Placement avoids overlaps: with place and target (an alias) the item goes near, inside (a frame) or below it; without them it goes under everything. To copy a diagram or draw an exact layout, give x, y, w and h of every item instead, scaled alike from the original: frames first (an item inside a frame's area joins it), then the items; a later item is drawn over an earlier one. Give an item a key (your own name for it) to tie the arrows in links to it in this same call; the answer says each key's alias. A text without w and h gets the size of its words. Optional style per item; w and h are ${MIN_SIZE}..${MAX_SIZE}; up to ${MAX_BATCH} items and arrows a call, all or nothing. If no answer comes back, send the same call with the same version again: what was already written is refused, never doubled.`,
    inputSchema: { properties: { board, version, items: Items({ key: { type: "string" }, type: { type: "string", enum: ["note", "text", "shape", "frame"] }, text: { type: "string" }, shape: SHAPE, noteSize: NOTE_SIZE, author: AUTHOR, ...box, ...STYLE, ...where }, ["type", "text"]), links: { ...Items(LINK, ["from", "to"]), description: "Arrows, as in zorel_board_connect; from and to also take the keys of these items." } }, required: ["board", "items"] },
    writes: true
  },
  {
    name: "zorel_board_update",
    description: "Change an element by alias (a note, shape, text, frame or an arrow a1): text, any style field, shape kind, note size, size (w, h), or move it to x and y, or near, inside or below another; a frame takes its items along. For an arrow also route, startHead, endHead, bend, via, fromSide, toSide, labelAt, label. order puts it in front of or behind everything. locked (all|background) locks it; group (new, or an alias already grouped) joins a group. Unlocking is for people.",
    inputSchema: { properties: { board, version, items: Items({ id: { type: "string" }, text: { type: "string" }, shape: SHAPE, noteSize: NOTE_SIZE, author: AUTHOR, ...STYLE, ...CONNECTOR, label: word("Arrow label."), order: { type: "string", enum: ["front", "back"] }, locked: word(listOf("locked")), group: word("new, or an alias in a group."), ...box, ...where }, ["id"]) }, required: ["board", "items"] },
    writes: true
  },
  {
    name: "zorel_board_connect",
    description: "Draw arrows between elements by alias, or to a loose point. Elbow route with an arrowhead at the end by default; optional label, heads, colour, weight, line style, the side each end leaves from and the corners it passes through (via).",
    inputSchema: { properties: { board, version, links: Items(LINK, ["from", "to"]) }, required: ["board", "links"] },
    writes: true
  },
  {
    name: "zorel_board_embed",
    description: "Embed another artifact (or a part of it: a document page or section, a board frame) on the board as a live card. You can only embed what the person can read; anything else is refused. Placement works like add (place + anchor alias).",
    inputSchema: { properties: { board, version, items: Items({ ref: { type: "object", description: "What to embed: { artifact: id, target?: { kind: page|section|block|frame, id }, mode?: live (default, follows the source)|card (frozen), v?: pinned version }.", properties: { artifact: { type: "string" }, target: { type: "object", properties: { kind: { type: "string" }, id: { type: "string" } } }, mode: { type: "string", enum: ["card", "live"] }, v: { type: "number" } }, required: ["artifact"] }, place: where.place, anchor: { type: "string", description: "An alias from the outline the card goes near, inside (a frame) or below." } }, ["ref"]) }, required: ["board", "items"] },
    writes: true
  },
  {
    name: "zorel_board_arrange",
    description: `Lay out elements by alias: ${LAYOUTS.join(", ")}. grid, columns, flow (left to right along the arrows) and tree reposition; align-* line up edges or centres; distribute-h/v space them evenly.`,
    inputSchema: { properties: { board, version, ids: { type: "array", items: { type: "string" }, maxItems: 500 }, layout: { type: "string", enum: LAYOUTS } }, required: ["board", "ids", "layout"] },
    writes: true
  },
  {
    name: "zorel_board_group",
    description: "Group elements so they move together, ungroup them, or lock them (mode all or background). Aliases from the outline; people unlock.",
    inputSchema: { properties: { board, version, ids: { type: "array", items: { type: "string" }, maxItems: 500 }, action: { type: "string", enum: ["group", "ungroup", "lock"] }, mode: word(listOf("locked")) }, required: ["board", "ids", "action"] },
    writes: true
  },
  {
    name: "zorel_board_delete",
    description: "Delete elements by alias; arrows tied to them go too. The person can undo it.",
    inputSchema: { properties: { board, version, ids: { type: "array", items: { type: "string" }, maxItems: 500 } }, required: ["board", "ids"] },
    writes: true
  }
] as const

type Args = Record<string, unknown>
const list = (v: unknown): Args[] => (Array.isArray(v) ? v.filter((x): x is Args => !!x && typeof x === "object") : [])
const moves = (i: Args) => (i.place && i.target ? [{ op: "move", id: i.id, at: { place: i.place, target: i.target } }] : [])
/** The defined values of `keys` from an item: arguments map 1:1 onto op fields, so one key list per op is the whole mapping. */
const pick = (i: Args, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => i[k] !== undefined).map((k) => [k, i[k]]))
const STYLE_KEYS = ["color", "fill", "stroke", "strokeWidth", "strokeStyle", "corner", "fontSize", "fontPx", "font", "weight", "textColor", "align", "bold"]
const CONNECTOR_KEYS = ["route", "startHead", "endHead", "bend", "via", "labelAt", "fromSide", "toSide"]
const ADD_KEYS = ["key", "shape", "noteSize", "author", "x", "y", "w", "h", ...STYLE_KEYS]
const UPDATE_KEYS = ["text", "shape", "noteSize", "author", "order", "locked", "group", "label", "x", "y", "w", "h", ...STYLE_KEYS, ...CONNECTOR_KEYS]
const CONNECT_KEYS = ["label", "color", "strokeWidth", "strokeStyle", ...CONNECTOR_KEYS]
const connects = (links: unknown) => list(links).map((l) => ({ op: "connect", from: l.from, to: l.to, ...pick(l, CONNECT_KEYS) }))
const GROUP_OPS: Readonly<Record<string, (a: Args) => unknown>> = {
  group: (a) => ({ op: "group", ids: a.ids }),
  ungroup: (a) => ({ op: "ungroup", ids: a.ids }),
  lock: (a) => ({ op: "lock", ids: a.ids, mode: a.mode ?? "all" })
}

// One builder per write tool: the arguments an agent sends become semantic ops.
const BUILDERS: Readonly<Record<string, (a: Args) => unknown[]>> = {
  zorel_board_add: (a) => [...list(a.items).map((i) => ({ op: "add", type: i.type, text: i.text ?? "", ...pick(i, ADD_KEYS), ...(i.target ? { at: { place: i.place ?? "near", target: i.target } } : {}) })), ...connects(a.links)],
  zorel_board_update: (a) => list(a.items).flatMap((i) => [...(Object.keys(pick(i, UPDATE_KEYS)).length ? [{ op: "update", id: i.id, ...pick(i, UPDATE_KEYS) }] : []), ...moves(i)]),
  zorel_board_connect: (a) => connects(a.links),
  zorel_board_embed: (a) => list(a.items).map((i) => ({ op: "embed", ref: { ...(i.ref as Args), mode: (i.ref as Args | undefined)?.mode ?? "live" }, ...(i.anchor ? { at: { place: i.place ?? "near", target: i.anchor } } : {}) })),
  zorel_board_arrange: (a) => [{ op: "arrange", ids: a.ids, layout: a.layout }],
  zorel_board_group: (a) => (GROUP_OPS[String(a.action)] ? [GROUP_OPS[String(a.action)]!(a)] : []),
  zorel_board_delete: (a) => [{ op: "delete", ids: a.ids }]
}
const ACTION: Readonly<Record<string, string>> = { zorel_board_add: "adding", zorel_board_update: "editing", zorel_board_connect: "connecting", zorel_board_embed: "embedding", zorel_board_arrange: "arranging", zorel_board_group: "grouping", zorel_board_delete: "deleting" }
const decodeOps = Schema.decodeUnknownOption(Schema.Array(BoardOp))
const firstAlias = (a: Args): string => str(list(a.items)[0]?.id ?? list(a.items)[0]?.target ?? list(a.links)[0]?.from ?? (Array.isArray(a.ids) ? a.ids[0] : ""), 32) || "board"

/** Resolves every embed of the board (one batch) into the words the outline shows, keyed by element id. */
const embedsOf = (ctx: TurnToolCtx, doc: Y.Doc) =>
  Effect.gen(function* () {
    const els = readBoard(doc).elements.filter((e) => e.type === "embed")
    if (!els.length || !ctx.ports.refs) return new Map(els.map((e) => [e.id, "(not resolved)"]))
    const refs = els.map((e) => e.ref ?? { artifact: "", mode: "card" as const })
    const answers = yield* ctx.ports.refs.resolve(ctx, refs.filter((r) => r.artifact))
    let next = 0
    return new Map(els.map((e) => {
      const r = e.ref ? answers[next++] : undefined
      return [e.id, r ? embedWords(r) : "(not resolved)"]
    }))
  })

const read = (open: OpenBoard, a: Args, embeds?: ReadonlyMap<string, string>) => {
  const q = { ...(embeds ? { embeds } : {}), ...(str(a.element) ? { element: str(a.element, 32) } : {}), ...(str(a.frame) ? { section: str(a.frame, 32) } : {}), ...(str(a.text) ? { text: str(a.text, 200) } : {}), ...(str(a.kind) ? { kind: str(a.kind, 16) } : {}), ...(typeof a.limit === "number" ? { limit: a.limit } : {}), ...(a.positions === true ? { positions: true } : {}), maxChars: 8000 }
  return textResult(boardAdapter.outline(open.doc, q))
}

const JSON_CHARS = 60_000
/** The board's elements whole, as JSON lines, as many as fit from `offset`. */
const readJson = (open: OpenBoard, a: Args) => {
  const scene = readBoard(open.doc)
  const [frame, kind, text] = [str(a.frame, 32), str(a.kind, 16), str(a.text, 200).toLowerCase()]
  const frameId = frame ? aliasesOf(scene).toId.get(frame) : undefined
  if (frame && !frameId) return textResult(`There is no frame ${frame} on this board.`, true)
  const inside = new Set(scene.elements.filter((e) => e.id === frameId || e.frameId === frameId).map((e) => e.id))
  const touches = (e: (typeof scene.elements)[number]) => [e.from, e.to].some((end) => end && "shape" in end && inside.has(end.shape))
  const lines = jsonLines(scene, (e) => (!frameId || inside.has(e.id) || touches(e)) && (!kind || e.type === kind) && (!text || e.text.toLowerCase().includes(text)))
  const from = Math.max(0, Math.floor(typeof a.offset === "number" && Number.isFinite(a.offset) ? a.offset : 0))
  let [end, size] = [from, 0]
  while (end < lines.length && (end === from || size + lines[end]!.length <= JSON_CHARS)) size += lines[end++]!.length + 1
  return textResult(`${lines.slice(from, end).join("\n")}\n${lines.length} elements in all${end < lines.length ? `; next ${end}` : ""}\nversion ${docVersion(open.doc)}`)
}

const look = (open: OpenBoard, a: Args, thumbOf?: ThumbOf): ToolEffect =>
  Effect.gen(function* () {
    const scene = readBoard(open.doc)
    const [frame, sides] = [str(a.frame, 32), [a.x, a.y, a.w, a.h]]
    const at = frame ? scene.elements.find((e) => e.type === "frame" && e.id === aliasesOf(scene).toId.get(frame)) : undefined
    if (frame && !at) return yield* new ToolRefusal({ message: `There is no frame ${frame} on this board.` })
    const [x, y, w, h] = sides.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : Number.NaN)) as [number, number, number, number]
    const part = sides.some((v) => v !== undefined)
    if (part && !(Number.isFinite(x) && Number.isFinite(y) && w >= MIN_SIZE && h >= MIN_SIZE)) return yield* new ToolRefusal({ message: "To see a part, give x, y, w and h together." })
    const view = at ? { x: at.x - 24, y: at.y - 48, w: at.w + 48, h: at.h + 72 } : part ? { x, y, w, h } : undefined
    const { png, scale } = yield* Effect.catch(boardPicture(scene, { view, thumbOf, light: a.theme === "light" }), (e) => Effect.andThen(Effect.logWarning("a board could not be drawn", e), Effect.fail(new ToolRefusal({ message: "The picture could not be made. Use zorel_board_read with positions." }))))
    const words = `${at ? `Frame ${frame}` : part ? "Part of the board" : "The whole board"}, version ${docVersion(open.doc)}.${scale < 0.6 ? " Its texts are small here: look at one frame, or at a part with x, y, w and h, to read them." : ""}`
    return { content: [{ type: "text", text: words }, { type: "image", data: Buffer.from(png).toString("base64"), mimeType: "image/png" }] }
  })

export const boardCall = (ctx: TurnToolCtx, name: string, args: Args): ToolEffect =>
  Effect.scoped(
    Effect.gen(function* () {
      const access = ctx.ports.boards
      if (!access) return yield* new ToolRefusal({ message: "Boards are not reachable from this chat yet." })
      const looks = name === "zorel_board_look"
      const write = !looks && name !== "zorel_board_read"
      const open = yield* access.open(ctx, str(args.board, 100), write)
      if (looks) return yield* look(open, args, access.thumb && ((id, width) => access.thumb!(ctx, id, width)))
      if (!write && args.format === "json") return readJson(open, args)
      if (!write) return read(open, args, yield* embedsOf(ctx, open.doc))
      const ops = decodeOps(BUILDERS[name]?.(args) ?? [])
      if (ops._tag === "None" || !ops.value.length) return yield* new ToolRefusal({ message: "Nothing to apply: check the arguments (aliases come from zorel_board_read)." })
      yield* checkEmbeds(ctx, str(args.board, 100), "board", ops.value.flatMap((o) => (o.op === "embed" ? [o.ref] : [])))
      const seen = typeof args.version === "number" ? args.version : undefined
      if (seen !== undefined && seen !== docVersion(open.doc)) {
        return yield* new ToolRefusal({ message: `The board changed since you read it (version ${seen} is now ${docVersion(open.doc)}). Current state:\n${boardAdapter.outline(open.doc, { maxChars: 8000 })}` })
      }
      const s = yield* ctx.step(`Board: ${ACTION[name]}`, name)
      open.present?.(firstAlias(args), ACTION[name]!)
      yield* markWrite(ctx)
      const done = yield* Effect.result(boardAdapter.apply(open.doc, ops.value, { type: "agent", id: ctx.agent?.id ?? "agent" }))
      if (done._tag === "Failure") {
        yield* ctx.finish(s, "error", done.failure.message)
        return yield* new ToolRefusal({ message: `${done.failure.message}\n${done.failure.outline ?? ""}`.trim() })
      }
      yield* endArtifactStep(ctx, s, str(args.board, 100), done.success.summary)
      return textResult(`Done: ${done.success.summary}. The board is at version ${done.success.version}.`)
    })
  )

export const boards: TurnToolModule = { defs: BOARD_TOOLS, handle: (ctx, name, args) => boardCall(ctx, name, args) }
