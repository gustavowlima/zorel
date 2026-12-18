// The logic of picking an option, apart from the panel that shows it: which options a search leaves, whether "Create" is
// offered, and the rows (options, then the create row) the keyboard walks; and OptionApi, what an editor may do to the options.
import type { Option } from "@zorel/table-core"

const fold = (s: string) => s.trim().toLowerCase()

/** The options whose label holds the query (all of them for an empty query), in the list's own order. */
export const matching = (options: readonly Option[], query: string): Option[] => (fold(query) ? options.filter((o) => fold(o.label).includes(fold(query))) : [...options])

/** "Create" is offered for text that no option already has (case and edge spaces ignored). */
export const canCreate = (options: readonly Option[], query: string): boolean => !!query.trim() && !options.some((o) => fold(o.label) === fold(query))

export type PickRow = { readonly kind: "option"; readonly option: Option } | { readonly kind: "create"; readonly label: string }

export const pickRows = (options: readonly Option[], query: string): PickRow[] => [
  ...matching(options, query).map((option): PickRow => ({ kind: "option", option })),
  ...(canCreate(options, query) ? [{ kind: "create", label: query.trim() } as const] : [])
]

/** The row an arrow key leads to (it stops at both ends). */
export const stepRow = (active: number, key: "ArrowUp" | "ArrowDown", count: number): number => Math.max(0, Math.min(count - 1, active + (key === "ArrowDown" ? 1 : -1)))

/** What a select editor may do to the field's options, without knowing the table: the editor hands these to the cell. */
export interface OptionApi {
  /** A new option; `null` when the table refuses (a duplicate, the limit). The cell takes it in the same edit when `pick` is set. */
  create(label: string, pick?: boolean): Option | null
  /** `false` when the table refuses the edit (a name another option has). */
  edit(optionId: string, patch: { label?: string; color?: string }): boolean
  remove(optionId: string): void
  /** How many records hold the option. */
  use(optionId: string): number
}
