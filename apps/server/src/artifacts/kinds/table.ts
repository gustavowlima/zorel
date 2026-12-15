// The table kind (spec 044 data tables): the live state is a Yjs doc (fields, views, records by id), the saved version is the
// `zorel-table` JSON, what an agent reads is the schema plus a page of records. Ops come from table-core and are all or nothing.
import type { TableOp } from "@zorel/contracts/table"
import { applyOps, parseTable, renderTable, serialize, starterTable, TableError, type OpsResult, type Table } from "@zorel/table-core"
import { readTable, updateOf, versionOf, writeTable } from "@zorel/table-core/yjs"
import { Effect } from "effect"
import { validateAnchor } from "@zorel/comment-core"
import { type Applied, type Author, type KindAdapter, OpError, type OutlineQuery } from "./types.ts"
import type * as Y from "yjs"

const DEFAULT_CHARS = 4000
const originOf = (who: Author) => `${who.type}:${who.id}`

export const tableVersion = versionOf

const outlineOf = (doc: Y.Doc, q: OutlineQuery): string => {
  const cap = q.maxChars ?? DEFAULT_CHARS
  try {
    const text = renderTable(readTable(doc), { ...(q.limit ? { limit: q.limit } : {}), maxChars: cap })
    return text.length > cap ? `${text.slice(0, cap)}… (cut: read the table with zorel_table_read)` : text
  } catch (e) {
    return e instanceof Error ? e.message : "The table could not be read."
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** What a batch did, in words for the agent. */
export const summaryOf = (before: Table, r: OpsResult, ops: number): string => {
  const parts = [
    r.created.records.length ? `added ${plural(r.created.records.length, "record")}` : "",
    r.created.fields.length ? `added ${plural(r.created.fields.length, "field")}` : "",
    ...r.reports.map((x) => `field ${x.field}: ${x.converted} cells converted${x.dropped ? `, ${x.dropped} emptied` : ""}`),
    r.table.records.length < before.records.length ? `removed ${plural(before.records.length - r.table.records.length, "record")}` : ""
  ].filter(Boolean)
  return `${plural(ops, "change")} applied${parts.length ? `: ${parts.join("; ")}` : ""}`
}

export const tableAdapter: KindAdapter<"table"> = {
  kind: "table",
  validateAnchor: (anchor) => validateAnchor("table", anchor),
  empty: () => updateOf(starterTable()),
  toSnapshot: (doc) => ({ bytes: new TextEncoder().encode(serialize(readTable(doc))), contentType: "application/json" }),
  outline: (doc, q) => `${outlineOf(doc, q)}\nversion ${versionOf(doc)}`,
  fromSnapshot(doc, bytes, who) {
    return Effect.suspend(() => {
      let table: Table
      try {
        table = parseTable(new TextDecoder().decode(bytes)).table
      } catch {
        return Effect.fail(new OpError("The saved version could not be read."))
      }
      writeTable(doc, table, originOf(who)) // the diff drops what the version does not have and keeps what is equal
      return Effect.void
    })
  },
  apply(doc, ops: ReadonlyArray<TableOp>, who): Effect.Effect<Applied, OpError> {
    return Effect.suspend(() => {
      const before = readTable(doc)
      try {
        const done = applyOps(before, ops, { by: originOf(who) })
        writeTable(doc, done.table, originOf(who))
        return Effect.succeed({ version: versionOf(doc), summary: summaryOf(before, done, ops.length) })
      } catch (e) {
        if (e instanceof TableError) return Effect.fail(new OpError(e.message, outlineOf(doc, { maxChars: 1500 })))
        console.error("table change not applied:", e)
        return Effect.fail(new OpError("The change could not be applied."))
      }
    })
  }
}
