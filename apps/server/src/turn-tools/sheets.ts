// Agent tools for sheets (zorel_sheet_read, zorel_sheet_write) (spec 044, plan section 9). A tool never reaches storage or a
// socket: it asks a `SheetHost` for the artifact's live document (the host checks access: view to read, edit to write) and
// works on the Yjs doc through the sheet adapter. The turn carries it as `ctx.ports.sheets`; without one
// the tools answer that sheets are not available. Listing the tools to the model (`defs` in open.ts) is W9's line.
import { PALETTE_IDS, SheetOp } from "@zorel/contracts/sheet"
import { canonicalPaletteOrHex } from "@zorel/contracts/hex-color"
import { SheetError } from "@zorel/sheet-core"
import { Effect, Option, type Scope, Schema } from "effect"
import type * as Y from "yjs"
import { KIND_ADAPTERS, type Author } from "../artifacts/kinds/index" // before ./sheet.ts: the adapter table and its files import each other
import { renderRange, tabsOutline } from "../artifacts/kinds/sheet"
import { readWorkbook, versionOf } from "@zorel/sheet-core/yjs"
import { str, textResult, type ToolDef } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"
import { endArtifactStep, markWrite, type ToolEffect, ToolRefusal } from "./tool-effects"

/** What the host gives a tool: the live document and a way to show where the agent is working (a flag in the others' cells). */
export interface SheetRoom {
  readonly doc: Y.Doc
  working(target: string, action: string): void
}
export interface SheetHost {
  /** The room of the artifact for a read ("read": view access) or a write ("write": edit access), or the reason in words. The hold ends with the scope. */
  open(ctx: TurnToolCtx, artifactId: string, mode: "read" | "write"): Effect.Effect<SheetRoom, ToolRefusal, Scope.Scope>
}

export const SHEET_TOOLS: ReadonlyArray<ToolDef> = [
  {
    name: "zorel_sheet_read",
    description:
      "Read a spreadsheet artifact. Without a range you get its tabs (size, where the data is, the first row); with `range` (A1, e.g. \"Sales!A1:F40\" or \"B2:D9\") you get the cells as they show. Add `formulas` to see the formulas. Long ranges are cut: continue with `offset`. The answer ends with the sheet's `version`, which zorel_sheet_write needs.",
    inputSchema: {
      type: "object",
      properties: {
        artifact: { type: "string", description: "The artifact id." },
        tab: { type: "string", description: "Tab name; the first tab when omitted." },
        range: { type: "string", description: "A1 range, optionally with the tab: Sheet1!A1:C20." },
        formulas: { type: "boolean", description: "Also show each formula next to its value." },
        offset: { type: "number", description: "Skip this many rows of the range (to continue a cut answer)." }
      },
      required: ["artifact"]
    }
  },
  {
    name: "zorel_sheet_write",
    description:
      "Change a spreadsheet artifact. All `ops` apply or none do. Ops: {op:\"set\",range,value} (a string is typed text; \"=SUM(A1:A3)\" is a formula in English with A1 refs; a larger range repeats the value like the fill handle), {op:\"clear\",range}, {op:\"format\",range, then any of: format:general|number|currency|percent|date|text, decimals:0-10, bold, italic, underline, strike, wrap (true/false), align:left|center|right, valign:top|middle|bottom, textColor, fillColor (gray|red|orange|yellow|green|teal|blue|purple|pink, or a hex colour #rrggbb), borders:all|outer|inner|top|bottom|left|right|none; null clears align, valign, colours and decimals; only the given fields change}, {op:\"insert_rows\"|\"delete_rows\"|\"insert_cols\"|\"delete_cols\",tab?,at,count} (at is 1-based), {op:\"add_tab\",name}, {op:\"rename_tab\",tab,name}, {op:\"delete_tab\",tab}, {op:\"sort\",range,by,order:asc|desc} (by is the 1-based column inside the range), {op:\"move\",tab?,axis:rows|cols,at,count,to} (to: the position, counted before the move, the block lands in front of), {op:\"hide\"|\"unhide\",tab?,axis,at,count}, {op:\"resize\",tab?,axis,at,count,size} (px, null = default), {op:\"freeze\",tab?,rows,cols} (how many leading ones stay in view, 0 = none), {op:\"cell_type\",range,type:checkbox|list|none,options?,list?} (a checkbox cell holds TRUE or FALSE; a list cell is a dropdown of `options`; `list` is the id of an existing dropdown to change), {op:\"add_rule\",range,when:contains|notContains|equals|begins|ends|empty|notEmpty|eq|neq|gt|gte|lt|lte|between|before|after,a?,b?, then the look: textColor, fillColor, bold, italic, strike} (conditional formatting, computed as cells change: use it instead of colouring cells by value; dates are yyyy-mm-dd), {op:\"delete_rule\",tab?,rule}. The tab list of zorel_sheet_read shows rule and dropdown ids. Pass the `version` you read; if the sheet changed since, nothing is written and you get the current cells of the area.",
    inputSchema: {
      type: "object",
      properties: {
        artifact: { type: "string", description: "The artifact id." },
        tab: { type: "string", description: "The tab the ops work on when a range or op names none." },
        version: { type: "number", description: "The version zorel_sheet_read returned." },
        ops: { type: "array", items: { type: "object" }, description: "The changes, in order." }
      },
      required: ["artifact", "version", "ops"]
    }
  }
]

const quoteTab = (name: string) => `'${name.replaceAll("'", "''")}'`
const decodeOps = Schema.decodeUnknownOption(Schema.Array(SheetOp))

/** Ops as the agent sent them, with the default tab filled in where a range or an op names none. */
/** The first text or fill colour of the ops that is neither a palette id nor a hex, as the same words the board uses (`unknown_color`). */
export const unknownColor = (ops: unknown[]): string | null => {
  for (const op of ops) {
    for (const key of ["textColor", "fillColor"]) {
      const v = (op as Record<string, unknown> | null)?.[key]
      if (typeof v === "string" && canonicalPaletteOrHex(v, PALETTE_IDS) === null) return `unknown_color: unknown color ${v}; use a palette id (${PALETTE_IDS.join(", ")}) or #rrggbb`
    }
  }
  return null
}

const withTab = (ops: unknown[], tab: string): unknown[] =>
  ops.map((op) => {
    if (typeof op !== "object" || op === null) return op
    const o = op as Record<string, unknown>
    if (typeof o.range === "string" && tab && !o.range.includes("!")) return { ...o, range: `${quoteTab(tab)}!${o.range}` }
    if (tab && o.tab === undefined && ("at" in o || o.op === "freeze" || o.op === "delete_rule")) return { ...o, tab }
    return op
  })

const touched = (ops: ReadonlyArray<SheetOp>) => ops.flatMap((o) => ("range" in o ? [o.range] : []))[0]

const read = (ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.scoped(
    Effect.gen(function* () {
      const id = str(args.artifact, 100)
      if (!id) return yield* new ToolRefusal({ message: "artifact is required." })
      const room = yield* withRoom(ctx, id, "read")
      const body = yield* Effect.try({
        try: () => {
          const wb = readWorkbook(room.doc)
          const range = str(args.range, 200), tab = str(args.tab, 100)
          return range || tab ? renderRange(wb, { ...(range ? { range } : {}), ...(tab ? { tab } : {}), formulas: args.formulas === true, offset: typeof args.offset === "number" ? args.offset : 0 }) : tabsOutline(wb)
        },
        catch: (e) => new ToolRefusal({ message: e instanceof SheetError ? e.message : "Could not read the sheet." })
      })
      return textResult(`${body}\nversion: ${versionOf(room.doc)}`)
    })
  )

/** A rendering that may throw (a bad range) for the conflict message only: empty when it cannot be shown. */
const shown = (render: () => string) =>
  Effect.try(render).pipe(
    Effect.tapError((e) => Effect.logDebug(`sheet: could not render the conflict state: ${String(e)}`)),
    Effect.orElseSucceed(() => "")
  )

const write = (ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.scoped(
    Effect.gen(function* () {
      const id = str(args.artifact, 100)
      if (!id || typeof args.version !== "number" || !Array.isArray(args.ops) || !args.ops.length) return yield* new ToolRefusal({ message: "artifact, version and ops are required." })
      const color = unknownColor(args.ops)
      if (color) return yield* new ToolRefusal({ message: color })
      const ops = decodeOps(withTab(args.ops, str(args.tab, 100)))
      if (Option.isNone(ops)) return yield* new ToolRefusal({ message: "The ops do not match the sheet ops (see the tool description): check each op's fields." })
      const room = yield* withRoom(ctx, id, "write")
      // The presence is cleared however the write ends, before the host lets the room go.
      yield* Effect.addFinalizer(() => Effect.sync(() => room.working("", "")))
      const now = versionOf(room.doc)
      if (now !== args.version) {
        const area = touched(ops.value)
        const outline = area ? yield* shown(() => renderRange(readWorkbook(room.doc), { range: area })) : tabsOutline(readWorkbook(room.doc))
        return yield* new ToolRefusal({ message: `The sheet changed since you read it (version ${now}, you had ${args.version}). Nothing was written. Current state:\n${outline}\nversion: ${now}` })
      }
      const step = yield* ctx.step("Edit sheet", "zorel_sheet_write")
      yield* markWrite(ctx)
      room.working(touched(ops.value) ?? "", "writing") // the others see where the agent is before the cells change
      const who: Author = { type: "agent", id: ctx.agent?.id ?? "agent", runId: ctx.row.id }
      const done = yield* Effect.result(KIND_ADAPTERS.sheet.apply(room.doc, ops.value, who))
      if (done._tag === "Failure") {
        yield* ctx.finish(step, "error", done.failure.message)
        return yield* new ToolRefusal({ message: `Nothing was written: ${done.failure.message}${done.failure.outline ? `\n${done.failure.outline}` : ""}` })
      }
      yield* endArtifactStep(ctx, step, id, done.success.summary)
      return textResult(`${done.success.summary}.\nversion: ${done.success.version}`)
    })
  )

const withRoom = (ctx: TurnToolCtx, id: string, mode: "read" | "write") => {
  const host = ctx.ports.sheets
  return host ? host.open(ctx, id, mode) : Effect.fail(new ToolRefusal({ message: "Sheets are not available in this session." }))
}

const HANDLERS: Readonly<Record<string, (ctx: TurnToolCtx, args: Record<string, unknown>) => ToolEffect>> = {
  zorel_sheet_read: read,
  zorel_sheet_write: write
}

export const sheets: TurnToolModule = {
  defs: SHEET_TOOLS,
  handle: (ctx, name, args) => {
    const call = HANDLERS[name]
    return call ? call(ctx, args) : Effect.fail(new ToolRefusal({ message: `Tool not available: ${name}` }))
  }
}
