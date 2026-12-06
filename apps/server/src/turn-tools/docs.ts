// Agent tools for documents (zorel_doc_read, zorel_doc_edit) (spec 044, plan 3.4). Both go through the turn's `DocsPort` (ctx.ports.docs): the live
// room (W5) and the access check (`writable`, inside ArtifactService) live behind it, so this file only shapes what an
// agent sees and does: it reads an outline or one section, then edits with the version it read; presence is shown first.
import { DocOp } from "@zorel/contracts/doc"
import { Effect, Option, Schema } from "effect"
import type * as Y from "yjs"
import { KIND_ADAPTERS, type Author } from "../artifacts/kinds/index.ts"
import { str, textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"
import { runTool, ToolRefusal, type ToolEffect, endStep, markWrite, startStep } from "./tool-effects.ts"

export interface OpenedDoc { readonly doc: Y.Doc; readonly version: number }
export interface DocsPort {
  /** The live document the agent may read or write (write: `writable` passed), or why it may not. */
  open(ctx: TurnToolCtx, artifactId: string, mode: "read" | "write"): Effect.Effect<OpenedDoc, ToolRefusal>
  /** Shows the agent working on `target` in the room (an awareness entry) before and while it edits; `null` clears it. */
  presence(ctx: TurnToolCtx, artifactId: string, working: { readonly target: string; readonly action: string } | null): Effect.Effect<void>
  /** The author of the writes: the agent and the run, so the room can tag the versions it cuts. */
  author(ctx: TurnToolCtx): Author
}

export const DOC_TOOLS = [
  {
    name: "zorel_doc_read",
    description: "Read a document artifact. Without section: its version and an outline of sections (ids s0, s1, ...). With section: that section as Markdown. Read before you edit; edits name the version you read.",
    inputSchema: { properties: { artifact: { type: "string" }, section: { type: "string" } }, required: ["artifact"] },
    writes: false
  },
  {
    name: "zorel_doc_edit",
    description: "Edit a document artifact, all or nothing. version: the version zorel_doc_read gave. ops: replace_section {section, markdown}, insert_after {section, markdown}, replace_text {find, replace, section?} (find must appear exactly once), append {markdown}. Small, focused edits; people may be typing in the same document.",
    inputSchema: {
      properties: { artifact: { type: "string" }, version: { type: "number" }, ops: { type: "array", items: { type: "object" } } },
      required: ["artifact", "version", "ops"]
    },
    writes: true
  }
] as const

const decodeOps = Schema.decodeUnknownOption(Schema.Array(DocOp))
const adapter = KIND_ADAPTERS.document

const targetOf = (op: DocOp): string => ("section" in op && op.section ? op.section : "document")

const read = (port: DocsPort, ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const opened = yield* port.open(ctx, str(args.artifact, 200), "read")
    const section = str(args.section, 64)
    const text = yield* Effect.try({
      try: () => adapter.outline(opened.doc, section ? { section } : {}),
      catch: (error) => new ToolRefusal({ message: error instanceof Error ? error.message : String(error) })
    })
    return textResult(`Version ${opened.version}\n${text}`)
  })

const edit = (port: DocsPort, ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const id = str(args.artifact, 200)
    const decoded = decodeOps(args.ops)
    if (Option.isNone(decoded) || decoded.value.length === 0) return yield* new ToolRefusal({ message: "ops must be a non-empty list of valid document ops." })
    const ops = decoded.value
    const opened = yield* port.open(ctx, id, "write")
    if (Number(args.version) !== opened.version) {
      return yield* new ToolRefusal({ message: `The document changed (now version ${opened.version}, you read ${String(args.version)}). Current outline:\n${adapter.outline(opened.doc, {})}` })
    }
    const s = yield* startStep(ctx, "Edit document", "zorel_doc_edit", ops.map((op) => op.op).join(", "))
    yield* markWrite(ctx)
    yield* port.presence(ctx, id, { target: targetOf(ops[0]!), action: "editing" })
    // Presence is cleared however the edit ends.
    return yield* Effect.gen(function* () {
      const applied = yield* Effect.result(adapter.apply(opened.doc, ops, port.author(ctx)))
      if (applied._tag === "Failure") {
        yield* endStep(ctx, s, "error", applied.failure.message)
        return yield* new ToolRefusal({ message: `${applied.failure.message}${applied.failure.outline ? `\nCurrent outline:\n${applied.failure.outline}` : ""}` })
      }
      yield* endStep(ctx, s, "ok", applied.success.summary)
      return textResult(`Done: ${applied.success.summary}.`)
    }).pipe(Effect.ensuring(port.presence(ctx, id, null)))
  })

const CALLS: Readonly<Record<string, typeof read>> = { zorel_doc_read: read, zorel_doc_edit: edit }

export const docs: TurnToolModule = {
  defs: DOC_TOOLS,
  handle: (ctx, name, args) =>
    runTool(
      Effect.gen(function* () {
        const call = CALLS[name]
        if (!call) return yield* new ToolRefusal({ message: `Tool not available: ${name}` })
        const port = ctx.ports.docs
        if (!port) return yield* new ToolRefusal({ message: "Documents are not available on this server yet." })
        return yield* call(port, ctx, args)
      })
    )
}
