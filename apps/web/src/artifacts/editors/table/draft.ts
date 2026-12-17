// The pure side of a cell's text: the draft a cell opens with, what a draft stores, a day as the person reads it, and the local search over it.
import { locale } from "@zorel/i18n"
import { kindOf, type Field, type Parsed, type TableRecord, type Value } from "@zorel/table-core"

/** The text of a cell for editing and for search: the type's own `format`, empty for no value. */
export const draftOf = (field: Field, value: Value | undefined): string => (value === undefined ? "" : (kindOf(field)?.format(value, field) ?? String(value)))

/** What a typed draft stores (a number must be a number, a day a real day); empty text empties the cell. */
export const valueOfDraft = (field: Field, draft: string): Parsed => kindOf(field)?.parse(draft, field) ?? { ok: false, reason: "unknown type" }

/** An ISO day as the person's own date ("Dec 7, 2026"); anything that is not a day shows as it is. */
export const dayText = (iso: string, lang: string = locale()): string => {
  const [y, mo, d] = iso.split("-").map(Number)
  if (!y || !mo || !d) return iso
  return new Date(y, mo - 1, d).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" })
}

/** A number as the person reads it (12,5 in pt-BR, 12.5 in en); a stored value that is not finite shows as it is. */
export const numberText = (n: number, lang: string = locale()): string => (Number.isFinite(n) ? n.toLocaleString(lang, { maximumFractionDigits: 10 }) : String(n))

/** Local search over the rows a view shows: a record matches when any shown field's text holds the query (a select by its label, a date by its ISO day). Never saved. */
export const searchRows = (rows: readonly TableRecord[], fields: readonly Field[], query: string): readonly TableRecord[] => {
  const q = query.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((r) => fields.some((f) => draftOf(f, r.cells[f.id]).toLowerCase().includes(q)))
}
