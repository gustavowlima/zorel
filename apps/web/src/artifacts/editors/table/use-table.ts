// The editor's model: the table read from the room's Y.Doc (re-read on every change, ours or a remote one: the doc is the only
// source of truth) and the actions a person can take on it. Each action reads the doc afresh, applies one pure edit from
// edits.ts and writes the result back in one transaction under the origin LOCAL, so the undo manager takes it as one step
// and remote changes never.
import { hasUnknownType, viewFields, type Field, type Sort, type Table, type Value, type View } from "@zorel/table-core"
import { fieldsOf, observeTable, orderOf, readTable, recordsOf, viewsOf, writeCells, writeTable } from "@zorel/table-core/yjs"
import { useEffect, useMemo, useRef, useState } from "react"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import * as edit from "./edits"
import { m } from "./messages"
import type { OptionApi } from "./options"

export const LOCAL = "table-local"
const NO_ROOM = new Y.Doc() // an editor with no room has nothing to show

export interface RetypePlan { readonly dropped: number; readonly total: number }

export interface TableActions {
  setCell(record: string, field: string, value: Value | null): void
  /** A new record; returns its id (null when refused or read-only). */
  addRecord(): string | null
  duplicateRecord(id: string): string | null
  removeRecord(id: string): void
  addField(name: string, type: string): string | null
  renameField(id: string, name: string): boolean
  /** What a type change would empty, without changing anything. */
  planRetype(id: string, type: string): RetypePlan | null
  retypeField(id: string, type: string): void
  removeField(id: string): void
  setHidden(fieldId: string, hidden: boolean): void
  setSort(sort: Sort[]): void
  /** Drop every filter of the view (what hides a record from the person). */
  clearFilter(): void
  setWidth(fieldId: string, px: number): void
  /** The options of one select field; `record` is the cell that "create and pick" fills. */
  optionsOf(fieldId: string, record: string | null): OptionApi
  undo(): void
  redo(): void
}

export interface TableModel {
  readonly table: Table
  readonly view: View
  /** The columns of the view, in order. */
  readonly fields: readonly Field[]
  /** Read-only for this person (a viewer) or for this table (a type this version cannot read). */
  readonly readOnly: boolean
  readonly notice: string | null
  readonly error: string | null
  readonly actions: TableActions
  clearError(): void
}

const noticeOf = (table: Table): string | null => {
  const unknown = table.fields.filter((f) => hasUnknownType([f])).map((f) => `${f.name} (${f.type})`)
  return unknown.length ? m("readOnlyFields", { names: unknown.join(", ") }) : null
}

/** Null until the room has handed over the table (a table always has one view once it is synced). */
export function useTable(room: LiveRoom | null, readOnly: boolean): TableModel | null {
  const doc = room?.doc ?? NO_ROOM
  const [rev, setRev] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const undoer = useRef<Y.UndoManager | null>(null)
  const latest = useRef({ room, readOnly })
  latest.current = { room, readOnly }

  useEffect(() => observeTable(doc, () => setRev((n) => n + 1)), [doc])
  useEffect(() => {
    const manager = new Y.UndoManager([fieldsOf(doc), viewsOf(doc), recordsOf(doc), orderOf(doc)], { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 })
    undoer.current = manager
    return () => manager.destroy()
  }, [doc])

  // biome-ignore lint/correctness/useExhaustiveDependencies: rev is the signal that the doc changed; the doc object itself is stable
  const table = useMemo(() => (viewsOf(doc).length ? readTable(doc) : null), [doc, rev])
  const locked = readOnly || !table || hasUnknownType(table.fields)

  const actions = useMemo<TableActions>(() => {
    // One edit: the table as the doc holds it now, through `fn`, back in one transaction. A refusal is shown, never thrown.
    const apply = <T,>(fn: (t: Table, by: string) => { table: Table; out: T }): T | null => {
      if (latest.current.readOnly) return null
      const me = latest.current.room?.awareness.states().get(doc.clientID)
      const current = readTable(doc)
      if (hasUnknownType(current.fields)) return null
      try {
        const { table: next, out } = fn(current, `person:${me?.id ?? "me"}`)
        writeTable(doc, next, LOCAL)
        return out
      } catch (e) {
        setError(m("failed", { reason: edit.reasonOf(e) }))
        return null
      }
    }
    const viewId = () => readTable(doc).views[0]!.id
    const keep = <T,>(table: Table, out: T) => ({ table, out })
    const optionsOf = (fieldId: string, record: string | null): OptionApi => ({
      create: (label, pick) =>
        apply((t, by) => {
          const r = edit.addOption(t, fieldId, label, by)
          return keep(pick && record ? edit.withCell(r.table, record, fieldId, r.option.id) : r.table, r.option)
        }),
      edit: (optionId, patch) => apply((t, by) => keep(edit.editOption(t, fieldId, optionId, patch, by), true)) ?? false,
      remove: (optionId) => void apply((t, by) => keep(edit.removeOption(t, fieldId, optionId, by), null)),
      use: (optionId) => edit.optionUse(readTable(doc), fieldId, optionId)
    })
    return {
      setCell: (record, field, value) => {
        if (!latest.current.readOnly) writeCells(doc, [[record, field, value]], LOCAL)
      },
      addRecord: () => apply((t, by) => { const r = edit.addRecord(t, by); return keep(r.table, r.id) }),
      duplicateRecord: (id) => apply((t, by) => { const r = edit.duplicateRecord(t, id, by); return keep(r.table, r.id) }),
      removeRecord: (id) => void apply((t, by) => keep(edit.removeRecord(t, id, by), null)),
      addField: (name, type) => apply((t, by) => { const r = edit.addField(t, name, type, by); return keep(r.table, r.id) }),
      renameField: (id, name) => apply((t, by) => keep(edit.renameField(t, id, name, by), true)) ?? false,
      planRetype: (id, type) => {
        try {
          const r = edit.retypeField(readTable(doc), id, type, "person:me")
          return { dropped: r.dropped, total: r.total }
        } catch {
          return null
        }
      },
      retypeField: (id, type) => void apply((t, by) => keep(edit.retypeField(t, id, type, by).table, null)),
      removeField: (id) => void apply((t, by) => keep(edit.removeField(t, id, by), null)),
      setHidden: (fieldId, hidden) => void apply((t, by) => keep(edit.setHidden(t, viewId(), fieldId, hidden, by), null)),
      setSort: (sort) => void apply((t, by) => keep(edit.setSort(t, viewId(), sort, by), null)),
      clearFilter: () => void apply((t, by) => keep(edit.clearFilter(t, viewId(), by), null)),
      setWidth: (fieldId, px) => void apply((t, by) => keep(edit.setWidth(t, viewId(), fieldId, px, by), null)),
      optionsOf,
      undo: () => void (latest.current.readOnly ? null : undoer.current?.undo()),
      redo: () => void (latest.current.readOnly ? null : undoer.current?.redo())
    }
  }, [doc])

  return useMemo(() => {
    if (!table) return null
    const view = table.views[0]!
    return { table, view, fields: viewFields(table, view), readOnly: locked, notice: noticeOf(table), error, actions, clearError: () => setError(null) }
  }, [table, locked, error, actions])
}
