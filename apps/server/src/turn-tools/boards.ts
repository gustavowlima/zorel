// Agent tools for boards (zorel_board_read, _add, _update, _connect, _arrange, _delete) (spec 044 Appendix A). Every
// call reads or writes the board's live doc through `BoardAccess`, which the turn carries as `ctx.ports.boards` (the `writable` check lives behind it).
// A write may name the version it read; on a conflict it gets the current outline instead of a silent overwrite.
import { BoardOp } from "@zorel/contracts/board"
import { Effect, type Scope, Schema } from "effect"
import type * as Y from "yjs"
import { boardAdapter, docVersion } from "../artifacts/kinds/board.ts"
import { str, textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"
import { endStep, markWrite, runTool, startStep, type ToolEffect, ToolRefusal } from "./tool-effects.ts"

/** An open board: its doc and a way to show the agent working. The hold ends with the scope `open` was given. */
export interface OpenBoard {
  readonly doc: Y.Doc
  /** Shows the agent's cursor and highlight on an element before it is written (awareness of the room). */
  present?(target: string, action: string): void
}
export interface BoardAccess {
  /** The board, or why not (not found, view-only). Not allowed answers like not found. */
  open(ctx: TurnToolCtx, artifactId: string, write: boolean): Effect.Effect<OpenBoard, ToolRefusal, Scope.Scope>
}

const Items = (props: Record<string, unknown>, required: string[]) => ({ type: "array", maxItems: 100, items: { type: "object", properties: props, required } })
const board = { type: "string", description: "The board artifact id." }
const version = { type: "number", description: "The version zorel_board_read gave you; a write against a newer board fails with its outline." }
const where = { place: { type: "string", enum: ["near", "inside", "below"] }, target: { type: "string", description: "An alias from the outline (n1, f2...)." } }

export const BOARD_TOOLS = [
  {
    name: "zorel_board_read",
    description: "Read a board as a compact outline: frames with their items, short aliases (n1 note, f1 frame, s1 shape, a1 arrow), arrows as `n1 -> n2`, and its version. Filter by frame, text or kind; a big board comes back capped.",
    inputSchema: { properties: { board, frame: { type: "string" }, text: { type: "string" }, kind: { type: "string", enum: ["note", "text", "rect", "ellipse", "diamond", "frame", "freehand", "image"] }, limit: { type: "number" } }, required: ["board"] },
    writes: false
  },
  {
    name: "zorel_board_add",
    description: "Add notes, text, shapes or frames. Placement avoids overlaps: with place and target (an alias) the item goes near, inside (a frame) or below it; without them it goes under everything.",
    inputSchema: { properties: { board, version, items: Items({ type: { type: "string", enum: ["note", "text", "shape", "frame"] }, text: { type: "string" }, ...where }, ["type", "text"]) }, required: ["board", "items"] },
    writes: true
  },
  {
    name: "zorel_board_update",
    description: "Change the text or color of elements by alias, or move one next to, inside or below another. Colors: default, yellow, blue, green, pink, orange, purple, gray.",
    inputSchema: { properties: { board, version, items: Items({ id: { type: "string" }, text: { type: "string" }, color: { type: "string" }, ...where }, ["id"]) }, required: ["board", "items"] },
    writes: true
  },
  {
    name: "zorel_board_connect",
    description: "Draw arrows between elements by alias, with an optional label.",
    inputSchema: { properties: { board, version, links: Items({ from: { type: "string" }, to: { type: "string" }, label: { type: "string" } }, ["from", "to"]) }, required: ["board", "links"] },
    writes: true
  },
  {
    name: "zorel_board_arrange",
    description: "Lay out elements by alias as a grid, columns, a flow (left to right along the arrows) or a tree.",
    inputSchema: { properties: { board, version, ids: { type: "array", items: { type: "string" }, maxItems: 500 }, layout: { type: "string", enum: ["grid", "tree", "flow", "columns"] } }, required: ["board", "ids", "layout"] },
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

// One builder per write tool: the arguments an agent sends become semantic ops.
const BUILDERS: Readonly<Record<string, (a: Args) => unknown[]>> = {
  zorel_board_add: (a) => list(a.items).map((i) => ({ op: "add", type: i.type, text: i.text ?? "", ...(i.target ? { at: { place: i.place ?? "near", target: i.target } } : {}) })),
  zorel_board_update: (a) => list(a.items).flatMap((i) => [...(i.text !== undefined || i.color !== undefined ? [{ op: "update", id: i.id, ...(i.text !== undefined ? { text: i.text } : {}), ...(i.color !== undefined ? { color: i.color } : {}) }] : []), ...moves(i)]),
  zorel_board_connect: (a) => list(a.links).map((l) => ({ op: "connect", from: l.from, to: l.to, ...(l.label ? { label: l.label } : {}) })),
  zorel_board_arrange: (a) => [{ op: "arrange", ids: a.ids, layout: a.layout }],
  zorel_board_delete: (a) => [{ op: "delete", ids: a.ids }]
}
const ACTION: Readonly<Record<string, string>> = { zorel_board_add: "adding", zorel_board_update: "editing", zorel_board_connect: "connecting", zorel_board_arrange: "arranging", zorel_board_delete: "deleting" }
const decodeOps = Schema.decodeUnknownOption(Schema.Array(BoardOp))
const firstAlias = (a: Args): string => str(list(a.items)[0]?.id ?? list(a.items)[0]?.target ?? list(a.links)[0]?.from ?? (Array.isArray(a.ids) ? a.ids[0] : ""), 32) || "board"

const read = (open: OpenBoard, a: Args) => {
  const q = { ...(str(a.frame) ? { section: str(a.frame, 32) } : {}), maxChars: 8000 }
  return textResult(boardAdapter.outline(open.doc, q))
}

export const boardCall = (ctx: TurnToolCtx, name: string, args: Args): ToolEffect =>
  Effect.scoped(
    Effect.gen(function* () {
      const access = ctx.ports.boards
      if (!access) return yield* new ToolRefusal({ message: "Boards are not reachable from this chat yet." })
      const write = name !== "zorel_board_read"
      const open = yield* access.open(ctx, str(args.board, 100), write)
      if (!write) return read(open, args)
      const ops = decodeOps(BUILDERS[name]?.(args) ?? [])
      if (ops._tag === "None" || !ops.value.length) return yield* new ToolRefusal({ message: "Nothing to apply: check the arguments (aliases come from zorel_board_read)." })
      const seen = typeof args.version === "number" ? args.version : undefined
      if (seen !== undefined && seen !== docVersion(open.doc)) {
        return yield* new ToolRefusal({ message: `The board changed since you read it (version ${seen} is now ${docVersion(open.doc)}). Current state:\n${boardAdapter.outline(open.doc, { maxChars: 8000 })}` })
      }
      const s = yield* startStep(ctx, `Board: ${ACTION[name]}`, name)
      open.present?.(firstAlias(args), ACTION[name]!)
      yield* markWrite(ctx)
      const done = yield* Effect.result(boardAdapter.apply(open.doc, ops.value, { type: "agent", id: ctx.agent?.id ?? "agent" }))
      if (done._tag === "Failure") {
        yield* endStep(ctx, s, "error", done.failure.message)
        return yield* new ToolRefusal({ message: `${done.failure.message}\n${done.failure.outline ?? ""}`.trim() })
      }
      yield* endStep(ctx, s, "ok", done.success.summary)
      return textResult(`Done: ${done.success.summary}. The board is at version ${done.success.version}.`)
    })
  )

export const boards: TurnToolModule = { defs: BOARD_TOOLS, handle: (ctx, name, args) => runTool(boardCall(ctx, name, args)) }
