// Agent tools for documents (zorel_doc_read, zorel_doc_edit) (spec 044, plan 3.4). Both go through the turn's `DocsPort` (ctx.ports.docs): the live
// room (W5) and the access check (`writable`, inside ArtifactService) live behind it, so this file only shapes what an
// agent sees and does: it reads an outline or one section, then edits with the version it read; presence is shown first.
import { DocOp } from "@zorel/contracts/doc"
import { Effect, Option, Schema } from "effect"
import type * as Y from "yjs"
import { KIND_ADAPTERS, type Author } from "../artifacts/kinds/index.ts"
import { docRefs } from "../artifacts/kinds/doc.ts"
import { str, textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"
import { checkEmbeds, embedWords } from "./embeds.ts"
import { runTool, ToolRefusal, type ToolEffect, endArtifactStep, endStep, markWrite, startStep } from "./tool-effects.ts"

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
    description: "Read a document artifact. A document has one or more pages (ids like p1). Without section: its version, the page list when there is more than one, and an outline of the headings of one page (ids s0, s1, ...). With section: that section as Markdown. page: the page to read (default: the first). Read before you edit; edits name the version you read.",
    inputSchema: { properties: { artifact: { type: "string" }, page: { type: "string" }, section: { type: "string" } }, required: ["artifact"] },
    writes: false
  },
  {
    name: "zorel_doc_edit",
    description: "Edit a document artifact, all or nothing. version: the version zorel_doc_read gave. ops: replace_section {section, markdown, page?}, insert_after {section, markdown, page?}, replace_text {find, replace, section?, page?} (find is the plain text as it reads, without Markdown marks, and must appear exactly once; replace is Markdown), append {markdown, page?}; page is a page id from zorel_doc_read (default: the first page; section ids belong to that page). data_table {table: table artifact id, after?, page?} (shows a table artifact inline as a data table; read and edit its records with the table tools), remove_data_table {table, page?} (takes the block off, the table stays). Page ops: embed {ref: {artifact, target?: {kind: page|section|block|frame, id}, mode?: live (default, follows the source)|card (frozen)}, after?: section id, page?} (shows another artifact as a card; you can only embed what the person may open), add_page {title, markdown?, after?}, rename_page {page, title}, delete_page {page} (a document keeps at least one page), reorder_pages {order: [every page id]}. Markdown may carry a text colour or highlight as inline HTML, hex only: <span style='color:#rrggbb;background-color:#rrggbb'>text</span> (any other colour value stays literal text). Small, focused edits; people may be typing in the same document.",
    inputSchema: {
      properties: { artifact: { type: "string" }, version: { type: "number" }, ops: { type: "array", items: { type: "object" } } },
      required: ["artifact", "version", "ops"]
    },
    writes: true
  }
] as const

const decodeOpsStrict = Schema.decodeUnknownOption(Schema.Array(DocOp))
/** An embed without a mode follows its source ("live"); "card" is the explicit choice of a frozen one. */
const liveByDefault = (ops: unknown): unknown =>
  Array.isArray(ops) ? ops.map((op) => (op && typeof op === "object" && (op as { op?: unknown }).op === "embed" && (op as { ref?: unknown }).ref && typeof (op as { ref: object }).ref === "object" ? { ...op, ref: { mode: "live", ...(op as { ref: object }).ref } } : op)) : ops
const decodeOps = (ops: unknown) => decodeOpsStrict(liveByDefault(ops))
const adapter = KIND_ADAPTERS.document

const targetOf = (op: DocOp): string => ("section" in op && op.section ? op.section : "page" in op && op.page ? op.page : "document")

/** The embeds the document holds, one line each (empty without a resolver or without embeds). */
const embedsText = (ctx: TurnToolCtx, doc: Y.Doc) =>
  Effect.gen(function* () {
    const cards = docRefs(doc).slice(0, 50)
    const tables = docRefs(doc, "dataTable").slice(0, 50)
    if (!ctx.ports.refs || !(cards.length || tables.length)) return ""
    const words = (refs: typeof cards, label: string) => Effect.map(refs.length ? ctx.ports.refs!.resolve(ctx, refs) : Effect.succeed([]), (rs) => rs.map((r, i) => `${label} -> ${embedWords(r)}${label === "data table" ? ` id ${refs[i]!.artifact}` : ""}`))
    const lines = [...(yield* words(tables, "data table")), ...(yield* words(cards, "embed"))]
    return `\n\nEmbeds:\n${lines.join("\n")}`
  })

const read = (port: DocsPort, ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const opened = yield* port.open(ctx, str(args.artifact, 200), "read")
    const section = str(args.section, 64)
    const page = str(args.page, 16)
    const text = yield* Effect.try({
      try: () => adapter.outline(opened.doc, { ...(page ? { page } : {}), ...(section ? { section } : {}) }),
      catch: (error) => new ToolRefusal({ message: error instanceof Error ? error.message : String(error) })
    })
    return textResult(`Version ${opened.version}\n${text}${section ? "" : yield* embedsText(ctx, opened.doc)}`)
  })

const edit = (port: DocsPort, ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const id = str(args.artifact, 200)
    const decoded = decodeOps(args.ops)
    if (Option.isNone(decoded) || decoded.value.length === 0) return yield* new ToolRefusal({ message: "ops must be a non-empty list of valid document ops." })
    const ops = decoded.value
    yield* checkEmbeds(ctx, id, "document", ops.flatMap((op) => (op.op === "embed" ? [op.ref] : op.op === "data_table" ? [{ artifact: op.table, mode: "live" as const }] : [])))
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
      yield* endArtifactStep(ctx, s, id, applied.success.summary)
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
