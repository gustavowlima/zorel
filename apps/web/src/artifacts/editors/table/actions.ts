// What each menu row does: id -> function of the editor's context. One table, no chain on the id.
import type { TableModel } from "./use-table"

export interface ActionCtx {
  readonly model: TableModel
  /** The field or record the menu was opened on. */
  readonly id: string
  /** The cell a record menu was opened on, when it was opened on one. */
  readonly field?: string | undefined
  comment?(record: string, field?: string): void
  readonly at: { x: number; y: number }
  /** `at`: where the menu was opened, the panel opens there. */
  openField(id: string, at: { x: number; y: number }): void
  askDeleteField(id: string): void
  select(record: string | null): void
}

export const ACTIONS: Readonly<Record<string, (c: ActionCtx) => void>> = {
  edit: (c) => c.openField(c.id, c.at),
  "sort-asc": (c) => c.model.actions.setSort([{ field: c.id, dir: "asc" }]),
  "sort-desc": (c) => c.model.actions.setSort([{ field: c.id, dir: "desc" }]),
  "sort-clear": (c) => c.model.actions.setSort([]),
  hide: (c) => c.model.actions.setHidden(c.id, true),
  "field-delete": (c) => c.askDeleteField(c.id),
  duplicate: (c) => c.select(c.model.actions.duplicateRecord(c.id)),
  "comment-record": (c) => c.comment?.(c.id),
  "comment-cell": (c) => c.field && c.comment?.(c.id, c.field),
  "record-delete": (c) => c.model.actions.removeRecord(c.id)
}
