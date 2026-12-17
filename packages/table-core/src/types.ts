// The table model (spec 044 data tables): typed fields, records addressed by id, and views. Pure data, no Yjs, no React.
import type { TableCondition, TableSort } from "@zorel/contracts/table"

export type { TableCondition as Condition, TableSort as Sort }

/** A stored cell value. A missing cell is empty; `null` is never stored. */
export type Value = string | number | boolean

/** `string`, not a union: a file from a newer version may carry a type this build does not know (it then opens read-only). */
export type FieldTypeId = string
export interface Option { id: string; label: string; /** a palette token, never a hex */ color: string }
export interface Field { id: string; name: string; type: FieldTypeId; options?: Option[]; width?: number }
export interface TableRecord { id: string; cells: Record<string, Value>; createdAt: number; createdBy: string }
export interface View {
  id: string
  name: string
  filter: TableCondition[]
  sort: TableSort[]
  hidden: string[]
  order?: string[]
  widths?: Record<string, number>
}
export interface Table { fields: Field[]; records: TableRecord[]; views: View[] }

export const LIMITS = { records: 20_000, fields: 100, options: 200, ops: 100 } as const

export type ErrorCode =
  | "too_many_ops" | "unknown_field" | "unknown_record" | "unknown_option" | "unknown_view" | "bad_value" | "bad_type"
  | "duplicate_name" | "duplicate_id" | "cells_not_converted" | "limit" | "bad_condition" | "read_only"
export interface OpError { index: number; code: ErrorCode; message: string }

/** Thrown by `applyOps`: nothing was applied; `errors` has one entry per op that failed (index is 0-based, -1 for the batch). */
export class TableError extends Error {
  constructor(readonly errors: readonly OpError[]) {
    super(errors.map((e) => (e.index >= 0 ? `${e.code}: ${e.message} (operation ${e.index + 1})` : `${e.code}: ${e.message}`)).join("; "))
  }
}

export type IdGen = () => string
export const randomId: IdGen = () => Math.random().toString(36).slice(2, 10).padEnd(6, "0")
/** An id not in `taken`. */
export const freshId = (taken: Iterable<string>, gen: IdGen = randomId): string => {
  const used = new Set(taken)
  for (let id = gen(); ; id = gen()) if (!used.has(id)) return id
}
