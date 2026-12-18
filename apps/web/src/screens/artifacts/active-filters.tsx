// The filters in effect as removable chips under the top bar (drawn only while one is on, so the bar never changes when the
// list is unfiltered). Each chip's x clears just that filter.
import { Close } from "@zorel/icons"
import type { ReactNode } from "react"
import { m } from "./messages"
import type { FilterId } from "./rules"

export function ActiveFilters({ ids, labelOf, onClear }: { ids: readonly FilterId[]; labelOf: (id: FilterId) => ReactNode; onClear: (id: FilterId) => void }) {
  if (ids.length === 0) return null
  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-2 p-0" aria-label={m("activeFilters")}>
      {ids.map((id) => (
        <li key={id} className="inline-flex h-(--control-h-sm) items-center gap-1 rounded-full border border-accent-line bg-accent-soft pr-0.5 pl-3 text-small text-accent-text">
          <span className="truncate">{labelOf(id)}</span>
          <button type="button" className="inline-flex size-(--control-h-xs) cursor-default items-center justify-center rounded-control-sm border-0 bg-transparent p-0 text-accent-text outline-none hover:bg-hover" aria-label={m("removeFilter", { name: String(labelOf(id)) })} onClick={() => onClear(id)}>
            <Close size={14} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  )
}
