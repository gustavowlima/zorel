// What the version drawer shows for two saved versions of a table (the server's `zorel-table` JSON): fields added, removed
// or renamed, how many records came or went, and the cells that changed.
import { emptyTable, parseTable, type Table } from "@zorel/table-core"
import { useMemo } from "react"
import type { Snapshot } from "../../shell/types"
import { ChangesView, DiffNote } from "../changes-view"
import { m } from "./messages"
import { diffTables } from "./table-diff"

/** The table of a saved version, or null when the bytes are not one of ours. */
export function tableOf(bytes: Uint8Array): Table | null {
  try {
    return parseTable(new TextDecoder().decode(bytes)).table
  } catch {
    return null
  }
}

/** The first version diffs against nothing: no bytes at all is an empty table, not an unreadable one. */
const snapshotTable = (s: Snapshot): Table | null => (s.bytes.length === 0 ? emptyTable() : tableOf(s.bytes))

export function TableDiff({ from, to }: { from: Snapshot; to: Snapshot }) {
  const diff = useMemo(() => {
    const [a, b] = [snapshotTable(from), snapshotTable(to)]
    return a && b ? diffTables(a, b) : null
  }, [from, to])
  if (!diff) return <DiffNote>{m("diffUnreadable")}</DiffNote>
  const fields = [...diff.fieldsAdded.map((n) => `${n}: ${m("diffAdded")}`), ...diff.fieldsRemoved.map((n) => `${n}: ${m("diffRemoved")}`), ...diff.fieldsRenamed.map((r) => `${r.from} ${m("diffRenamed")} ${r.to}`)]
  const records = [diff.recordsAdded ? `${diff.recordsAdded} ${m("diffAdded")}` : "", diff.recordsRemoved ? `${diff.recordsRemoved} ${m("diffRemoved")}` : ""].filter(Boolean)
  if (!fields.length && !records.length && !diff.changes.length) return <DiffNote>{m("diffNone")}</DiffNote>
  const rows = diff.changes.map((c, i) => ({ key: String(i), head: `${c.record} · ${c.field}`, before: c.before ?? m("diffEmpty"), after: c.after ?? m("diffEmpty") }))
  const note = records.length > 0 && <DiffNote>{`${m("diffRecords")}: ${records.join(", ")}`}</DiffNote>
  return <ChangesView lines={fields} linesLabel={m("diffFields")} note={note} rows={rows} rowsLabel={m("diffChanged")} more={(n) => m("diffMore", { n })} />
}
