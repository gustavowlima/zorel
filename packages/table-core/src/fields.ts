// One dictionary per field type: how a raw value parses, shows, compares, is empty and matches a condition. Everything that
// touches a cell (ops, filter, sort, the grid, paste, export) goes through FIELD_TYPES[type]; a new type is one entry.
import type { Field, Option, Value } from "./types.ts"

export type Parsed = { ok: true; value: Value | null } | { ok: false; reason: string }
export type MatchOp = "is" | "isNot" | "contains" | "gt" | "lt" | "before" | "after"

export interface FieldKind {
  /** A raw input (agent argument, typed text, paste) as the stored value; `null` empties the cell. */
  parse(raw: unknown, field: Field): Parsed
  /** The value as text (a select shows its label). */
  format(value: Value, field: Field): string
  /** Order of two non-empty values. */
  compare(a: Value, b: Value, field: Field): number
  /** Whether a stored value counts as empty (an unchecked box is empty). */
  empty(value: Value | null | undefined): boolean
  /** What an empty cell stands for when compared: null (nothing) for most types, false for a checkbox. */
  readonly blank: Value | null
  /** The condition ops this type supports besides empty / notEmpty. */
  readonly ops: readonly MatchOp[]
  /** A non-empty value against a condition's operand (already parsed with `parse`). */
  matches(value: Value, op: MatchOp, operand: Value, field: Field): boolean
}

const ok = (value: Value | null): Parsed => ({ ok: true, value })
const bad = (reason: string): Parsed => ({ ok: false, reason })
const blank = (raw: unknown) => raw === null || raw === undefined || raw === ""
const str = (v: Value) => String(v)
const fold = (v: Value) => str(v).toLowerCase()

/** The option a raw value names: its id, or its label (case-insensitive). */
export const findOption = (field: Field, raw: unknown): Option | undefined => {
  const text = String(raw)
  return field.options?.find((o) => o.id === text) ?? field.options?.find((o) => o.label.toLowerCase() === text.trim().toLowerCase())
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)

const TRUE = new Set(["true", "yes", "y", "1", "sim", "x", "checked"])
const FALSE = new Set(["false", "no", "n", "0", "nao", "não", "unchecked"])

const text: FieldKind = {
  parse: (raw) => (blank(raw) ? ok(null) : typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean" ? ok(String(raw)) : bad("expected text")),
  format: str,
  compare: (a, b) => str(a).localeCompare(str(b)),
  empty: (v) => v === null || v === undefined || v === "",
  blank: null,
  ops: ["is", "isNot", "contains"],
  matches: (v, op, x) => (op === "contains" ? fold(v).includes(fold(x)) : (fold(v) === fold(x)) === (op === "is"))
}

const number: FieldKind = {
  parse: (raw) => {
    if (blank(raw)) return ok(null)
    const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.trim().replace(",", ".")) : Number.NaN
    return Number.isFinite(n) ? ok(n) : bad("expected a finite number")
  },
  format: str,
  compare: (a, b) => Number(a) - Number(b),
  empty: (v) => v === null || v === undefined || v === "",
  blank: null,
  ops: ["is", "isNot", "gt", "lt"],
  matches: (v, op, x) => (op === "gt" ? Number(v) > Number(x) : op === "lt" ? Number(v) < Number(x) : (Number(v) === Number(x)) === (op === "is"))
}

const select: FieldKind = {
  parse: (raw, field) => {
    if (blank(raw)) return ok(null)
    const option = findOption(field, raw)
    return option ? ok(option.id) : bad(`no option "${String(raw)}" (options: ${(field.options ?? []).map((o) => o.label).join(", ") || "none"})`)
  },
  format: (v, field) => field.options?.find((o) => o.id === v)?.label ?? str(v),
  // Options sort by their position in the list, the order people curate.
  compare: (a, b, field) => (field.options?.findIndex((o) => o.id === a) ?? 0) - (field.options?.findIndex((o) => o.id === b) ?? 0),
  empty: (v) => v === null || v === undefined || v === "",
  blank: null,
  ops: ["is", "isNot", "contains"],
  matches: (v, op, x, field) =>
    op === "contains" ? select.format(v, field).toLowerCase().includes(fold(x)) : (v === x) === (op === "is")
}

const date: FieldKind = {
  parse: (raw) => (blank(raw) ? ok(null) : typeof raw === "string" && isDay(raw.trim()) ? ok(raw.trim()) : bad("expected an ISO day (YYYY-MM-DD)")),
  format: str,
  compare: (a, b) => str(a).localeCompare(str(b)),
  empty: (v) => v === null || v === undefined || v === "",
  blank: null,
  ops: ["is", "isNot", "before", "after"],
  matches: (v, op, x) => (op === "before" ? str(v) < str(x) : op === "after" ? str(v) > str(x) : (v === x) === (op === "is"))
}

const checkbox: FieldKind = {
  parse: (raw) => {
    if (blank(raw)) return ok(null)
    if (typeof raw === "boolean") return ok(raw)
    const t = String(raw).trim().toLowerCase()
    return TRUE.has(t) ? ok(true) : FALSE.has(t) ? ok(false) : bad("expected true or false")
  },
  format: (v) => (v === true ? "true" : "false"),
  compare: (a, b) => Number(a === true) - Number(b === true),
  empty: (v) => v !== true,
  blank: false,
  ops: ["is", "isNot"],
  matches: (v, op, x) => ((v === true) === (x === true)) === (op === "is")
}

/** Phase 1 types. Multi-select, person, url and long text join as entries here; nothing else dispatches on the type. */
export const FIELD_TYPES: Readonly<Record<string, FieldKind>> = { text, number, select, date, checkbox }

export const kindOf = (field: Field): FieldKind | undefined => (Object.hasOwn(FIELD_TYPES, field.type) ? FIELD_TYPES[field.type] : undefined)
export const isKnownType = (type: string): boolean => Object.hasOwn(FIELD_TYPES, type)
/** A table with a field of an unknown type opens read-only: its values cannot be read, edited or sorted safely. */
export const hasUnknownType = (fields: readonly Field[]): boolean => fields.some((f) => !isKnownType(f.type))
