// Data tables became sheets: at start, every artifact still saved as a `table` is made one, in the trash or inside a document
// too. Its saved versions are not touched (sheet-core reads both formats), so nothing is lost and history still opens. There
// is no "done" mark: a restored backup may bring tables back, and with none the query finds nothing.
import type { Anchor } from "@zorel/contracts/comments"
import { anchorKey } from "@zorel/comment-core"
import { convertTable, type ConvertedTable } from "@zorel/sheet-core"
import { updateOf } from "@zorel/sheet-core/yjs"
import { Effect } from "effect"
import * as Y from "yjs"
import { bytesOf } from "./blob-store/blob-store"
import type { Deps } from "./deps"
import { sheetExcerpt } from "./excerpt"
import { snapshotBytes } from "./kinds/sheet"
import { locate } from "./locate"
import type { ArtifactRow } from "./repo"

/** The table a live doc held: `fields` and `views` as lists of maps, `records` by id with a `c:<field>` key per cell. */
function tableOfDoc(doc: Y.Doc) {
  const records = doc.getMap<Y.Map<unknown>>("records")
  const ids = new Set([...doc.getArray<string>("recordOrder").toArray().filter((id) => records.has(id)), ...[...records.keys()].sort()])
  return {
    fields: doc.getArray<Y.Map<unknown>>("fields").toJSON(),
    views: doc.getArray<Y.Map<unknown>>("views").toJSON(),
    records: [...ids].map((id) => ({ id, cells: Object.fromEntries([...records.get(id)!].flatMap(([k, v]) => (k.startsWith("c:") ? [[k.slice(2), v]] : []))) }))
  }
}

type TableAnchor = { readonly kind: "table"; readonly v: number; readonly record: string; readonly field?: string; readonly quote?: string }

/** A comment on a record that is gone keeps its words and points at a row that is not there: the thread shows as orphaned. */
const sheetAnchor = (a: TableAnchor, table: ConvertedTable | null): Anchor => ({
  kind: "sheet", v: a.v, ...(table?.at(a.record, a.field) ?? { tab: "table", row: a.record, col: a.field ?? a.record }), ...(a.quote !== undefined && { quote: a.quote })
})

const convert = (d: Deps, row: ArtifactRow) =>
  Effect.gen(function* () {
    const saved = yield* d.store.liveLoad(row.id)
    const live = saved.state !== undefined || saved.updates.length > 0
    let source: unknown = null
    if (live) {
      const doc = new Y.Doc()
      if (saved.state) Y.applyUpdate(doc, saved.state)
      for (const u of saved.updates) Y.applyUpdate(doc, u.update)
      source = tableOfDoc(doc)
    } else if (row.currentVersion > 0) {
      // Storage that does not answer now is no reason to stop: the version is read again, as a sheet, when someone opens it.
      source = yield* locate(d, row).pipe(Effect.flatMap((f) => f.body()), Effect.flatMap(bytesOf), Effect.map((b) => JSON.parse(new TextDecoder().decode(b)) as unknown), Effect.catchCause((cause) => Effect.as(Effect.logWarning(`tables to sheets: could not read ${row.id}`, cause), null)))
    }
    const table = convertTable(source)
    const anchors = (yield* d.store.threadAnchors(row.id)).map((t) => {
      const anchor = sheetAnchor(JSON.parse(t.anchor) as TableAnchor, table)
      return { id: t.id, anchor: JSON.stringify(anchor), anchorKey: anchorKey(anchor) }
    })
    yield* d.store.tableToSheet(row.id, {
      ...(live && table && { live: updateOf(table.workbook) }),
      ...(table && { excerpt: sheetExcerpt({ bytes: snapshotBytes(table.workbook), contentType: "application/json" }) }),
      anchors
    })
  })

/** Answers how many became sheets. One that fails is logged and becomes a plain file (its last version downloads), and never stops the start. */
export const tablesToSheets = (d: Deps): Effect.Effect<number> =>
  Effect.gen(function* () {
    let done = 0
    for (const row of yield* d.store.tableRows()) {
      yield* convert(d, row).pipe(Effect.andThen(Effect.sync(() => done++)), Effect.catchCause((cause) => Effect.andThen(Effect.logError(`tables to sheets: ${row.id} was not converted`, cause), d.store.patchArtifact(row.id, { kind: "file" }))))
    }
    if (done > 0) yield* Effect.logInfo(`tables to sheets: ${done} converted`)
    return done
  })
