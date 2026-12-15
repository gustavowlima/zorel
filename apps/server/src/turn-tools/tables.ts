// Agent tools for tables (zorel_table_read, _add, _edit, _remove, _schema) (spec 044 data tables). A tool never reaches
// storage or a socket: it asks a `TableHost` for the artifact's live document (the host checks access: view to read, edit to
// write) and works on the Yjs doc through the table adapter. The turn carries it as `ctx.ports.tables`; without one the tools
// answer that tables are not available. Every write is one atomic batch (at most 100 ops); a failure lists {index, code, message}.
import { TableOp } from "@zorel/contracts/table"
import { renderTable } from "@zorel/table-core"
import { readTable, versionOf } from "@zorel/table-core/yjs"
import { Effect, Option, type Scope, Schema } from "effect"
import type * as Y from "yjs"
import { KIND_ADAPTERS, type Author } from "../artifacts/kinds/index.ts"
import { str, textResult, type ToolDef } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"
import { endArtifactStep, endStep, markWrite, runTool, startStep, type ToolEffect, ToolRefusal } from "./tool-effects.ts"

/** What the host gives a tool: the live document and a way to show where the agent is working. */
export interface TableRoom {
  readonly doc: Y.Doc
  working(target: string, action: string): void
}
export interface TableHost {
  /** The room of the artifact for a read ("read": view access) or a write ("write": edit access), or the reason in words. The hold ends with the scope. */
  open(ctx: TurnToolCtx, artifactId: string, mode: "read" | "write"): Effect.Effect<TableRoom, ToolRefusal, Scope.Scope>
}

const MAX = 100
const artifact = { type: "string", description: "The table artifact id." }
const version = { type: "number", description: "Optional: the version zorel_table_read gave you. When the table changed since, nothing is written and you get its current state. Records have ids, so most edits are safe without it." }
const cells = { type: "object", description: "Values by field name (or id): text as a string, number as a number, select as the option label (or id), date as YYYY-MM-DD, checkbox as true/false. null empties a cell.", additionalProperties: true }
const condition = { type: "object", properties: { field: { type: "string" }, op: { type: "string", enum: ["is", "isNot", "contains", "empty", "notEmpty", "gt", "lt", "before", "after"] }, value: {} }, required: ["field", "op"] }

export const TABLE_TOOLS: ReadonlyArray<ToolDef> = [
  {
    name: "zorel_table_read",
    description: "Read a table artifact: its fields (id, name, type, select options), the record count and a page of records as `id | cell | cell` lines. Filter with `filter` (all conditions must hold; ops is, isNot, contains, empty, notEmpty, gt/lt for numbers, before/after for dates) and order with `sort`; both default to the view's. Continue a long table with `offset`. The answer ends with the table's `version`.",
    inputSchema: {
      type: "object",
      properties: {
        artifact,
        view: { type: "string", description: "A view id or name; the first view when omitted." },
        filter: { type: "array", items: condition },
        sort: { type: "array", items: { type: "object", properties: { field: { type: "string" }, dir: { type: "string", enum: ["asc", "desc"] } }, required: ["field", "dir"] } },
        offset: { type: "number" },
        limit: { type: "number", description: "Records per page, 1 to 200 (default 50)." }
      },
      required: ["artifact"]
    }
  },
  {
    name: "zorel_table_add",
    description: `Add records to a table (up to ${MAX} at once; all are added or none). Each record is { cells } with values by field name. Returns the new record ids.`,
    inputSchema: { type: "object", properties: { artifact, version, records: { type: "array", maxItems: MAX, items: { type: "object", properties: { cells }, required: ["cells"] } } }, required: ["artifact", "records"] }
  },
  {
    name: "zorel_table_edit",
    description: `Change cells of existing records (up to ${MAX} cell changes in all; all apply or none). Each edit is { record: id, cells } and only the cells given change; null empties one.`,
    inputSchema: { type: "object", properties: { artifact, version, edits: { type: "array", items: { type: "object", properties: { record: { type: "string" }, cells }, required: ["record", "cells"] } } }, required: ["artifact", "edits"] }
  },
  {
    name: "zorel_table_remove",
    description: `Delete records by id (up to ${MAX}; all or none). This cannot be undone by the tool: confirm first when unsure.`,
    inputSchema: { type: "object", properties: { artifact, version, records: { type: "array", maxItems: MAX, items: { type: "string" } } }, required: ["artifact", "records"] }
  },
  {
    name: "zorel_table_schema",
    description: `Change the table's structure with ops (up to ${MAX}; all apply or none): {op:"addField",name,type:text|number|select|date|checkbox,options?:[{label,color?}]}, {op:"renameField",field,name}, {op:"retypeField",field,type,force?} (cells that do not convert are reported and refuse the change unless force:true empties them; to select, the distinct values become options), {op:"removeField",field} (deletes its cells), {op:"addOption",field,label,color?}, {op:"editOption",field,option,label?,color?} (records keep their value), {op:"removeOption",field,option} (empties the cells that used it), {op:"setView",view?,name?,filter?,sort?,hidden?,order?,widths?}. Fields and options may be named by id or name. Colours: gray, red, orange, yellow, green, teal, blue, purple, pink.`,
    inputSchema: { type: "object", properties: { artifact, version, ops: { type: "array", maxItems: MAX, items: { type: "object" } } }, required: ["artifact", "ops"] }
  }
]

const SCHEMA_OPS: ReadonlySet<string> = new Set(["addField", "renameField", "retypeField", "removeField", "addOption", "editOption", "removeOption", "setView"])
const decodeOps = Schema.decodeUnknownOption(Schema.Array(TableOp))
const items = (v: unknown): unknown[] | null => (Array.isArray(v) && v.length ? v : null)
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

/** The raw ops a write tool stands for (or the reason it cannot), before the contract validates them. */
type Build = (args: Record<string, unknown>) => unknown[] | string
const BUILD: Readonly<Record<string, { step: string; build: Build }>> = {
  zorel_table_add: {
    step: "Add table records",
    build: ({ records }) => {
      const list = items(records)
      if (!list || !list.every((r) => obj(r) && obj(r.cells))) return "records must be a list of { cells: {...} }."
      return list.map((r) => ({ op: "addRecord", cells: (r as { cells: unknown }).cells }))
    }
  },
  zorel_table_edit: {
    step: "Edit table records",
    build: ({ edits }) => {
      const list = items(edits)
      if (!list || !list.every((e) => obj(e) && typeof e.record === "string" && obj(e.cells))) return "edits must be a list of { record, cells: {...} }."
      return list.flatMap((e) => Object.entries((e as { cells: Record<string, unknown> }).cells).map(([field, value]) => ({ op: "setCell", record: (e as { record: string }).record, field, value })))
    }
  },
  zorel_table_remove: {
    step: "Remove table records",
    build: ({ records }) => {
      const list = items(records)
      return list && list.every((r) => typeof r === "string") ? list.map((record) => ({ op: "removeRecord", record })) : "records must be a list of record ids."
    }
  },
  zorel_table_schema: {
    step: "Change table schema",
    build: ({ ops }) => {
      const list = items(ops)
      if (!list) return "ops is required."
      const wrong = list.find((o) => !obj(o) || typeof o.op !== "string" || !SCHEMA_OPS.has(o.op))
      return wrong === undefined ? list : `zorel_table_schema takes ${[...SCHEMA_OPS].join(", ")} ops; use zorel_table_add / _edit / _remove for records.`
    }
  }
}

const withRoom = (ctx: TurnToolCtx, id: string, mode: "read" | "write") => {
  const host = ctx.ports.tables
  return host ? host.open(ctx, id, mode) : Effect.fail(new ToolRefusal({ message: "Tables are not available in this session." }))
}

const outline = (doc: Y.Doc) => Effect.try(() => renderTable(readTable(doc), { maxChars: 3000 })).pipe(Effect.orElseSucceed(() => ""))

const read = (ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.scoped(
    Effect.gen(function* () {
      const id = str(args.artifact, 100)
      if (!id) return yield* new ToolRefusal({ message: "artifact is required." })
      const room = yield* withRoom(ctx, id, "read")
      const body = yield* Effect.try({
        try: () => renderTable(readTable(room.doc), {
          ...(str(args.view, 100) && { view: str(args.view, 100) }),
          ...(Array.isArray(args.filter) && { filter: args.filter as never }),
          ...(Array.isArray(args.sort) && { sort: args.sort as never }),
          ...(typeof args.offset === "number" && { offset: args.offset }),
          ...(typeof args.limit === "number" && { limit: args.limit }),
          maxChars: 8000
        }),
        catch: (e) => new ToolRefusal({ message: e instanceof Error ? e.message : "Could not read the table." })
      })
      return textResult(`${body}\nversion: ${versionOf(room.doc)}`)
    })
  )

const write = (name: string): ((ctx: TurnToolCtx, args: Record<string, unknown>) => ToolEffect) => {
  const { step: title, build } = BUILD[name]!
  return (ctx, args) =>
    Effect.scoped(
      Effect.gen(function* () {
        const id = str(args.artifact, 100)
        if (!id) return yield* new ToolRefusal({ message: "artifact is required." })
        const raw = build(args)
        if (typeof raw === "string") return yield* new ToolRefusal({ message: raw })
        if (raw.length > MAX) return yield* new ToolRefusal({ message: `too_many_ops: at most ${MAX} changes per call, you sent ${raw.length}. Split it.` })
        const ops = decodeOps(raw)
        if (Option.isNone(ops)) return yield* new ToolRefusal({ message: "The changes do not match the table ops (see the tool description): check each field name, type, colour and value." })
        const room = yield* withRoom(ctx, id, "write")
        yield* Effect.addFinalizer(() => Effect.sync(() => room.working("", "")))
        const now = versionOf(room.doc)
        if (typeof args.version === "number" && args.version !== now) {
          return yield* new ToolRefusal({ message: `The table changed since you read it (version ${now}, you had ${args.version}). Nothing was written. Current state:\n${yield* outline(room.doc)}\nversion: ${now}` })
        }
        const s = yield* startStep(ctx, title, name)
        yield* markWrite(ctx)
        const first = ops.value[0]
        room.working(first && "record" in first ? first.record : "", "writing")
        const who: Author = { type: "agent", id: ctx.agent?.id ?? "agent", runId: ctx.row.id }
        const done = yield* Effect.result(KIND_ADAPTERS.table.apply(room.doc, ops.value, who))
        if (done._tag === "Failure") {
          yield* endStep(ctx, s, "error", done.failure.message)
          return yield* new ToolRefusal({ message: `Nothing was written: ${done.failure.message}${done.failure.outline ? `\n${done.failure.outline}` : ""}` })
        }
        yield* endArtifactStep(ctx, s, id, done.success.summary)
        return textResult(`${done.success.summary}.\nversion: ${done.success.version}`)
      })
    )
}

const HANDLERS: Readonly<Record<string, (ctx: TurnToolCtx, args: Record<string, unknown>) => ToolEffect>> = {
  zorel_table_read: read,
  zorel_table_add: write("zorel_table_add"),
  zorel_table_edit: write("zorel_table_edit"),
  zorel_table_remove: write("zorel_table_remove"),
  zorel_table_schema: write("zorel_table_schema")
}

export const tables: TurnToolModule = {
  defs: TABLE_TOOLS,
  handle: (ctx, name, args) => {
    const call = HANDLERS[name]
    return runTool(call ? call(ctx, args) : Effect.fail(new ToolRefusal({ message: `Tool not available: ${name}` })))
  }
}
