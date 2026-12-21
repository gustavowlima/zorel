// The app's find bar for a list or text inside the agenda: the shared SearchBar with the count and the previous and next
// buttons the editors have (artifacts/shared/find). The owner does the matching and moves the current one.
import { IconButton, SearchBar } from "@zorel/ui"
import { ChevronDown, ChevronUp } from "@zorel/icons"
import { m } from "../../artifacts/shared/find/messages"

interface AgendaFindProps {
  readonly label: string
  readonly query: string
  readonly onQuery: (query: string) => void
  readonly total: number
  /** The current match, from 0. */
  readonly at: number
  readonly onStep: (by: 1 | -1) => void
  readonly onClose: () => void
}

export function AgendaFind({ label, query, onQuery, total, at, onStep, onClose }: AgendaFindProps) {
  return (
    <SearchBar
      label={label}
      placeholder={m("placeholder")}
      value={query}
      onChange={onQuery}
      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); onStep(event.shiftKey ? -1 : 1) } }}
      count={query.trim() === "" ? "" : total === 0 ? m("none") : m("count", { at: at + 1, total })}
      tools={
        <>
          <IconButton icon={ChevronUp} label={m("prev")} onPress={() => onStep(-1)} isDisabled={total === 0} />
          <IconButton icon={ChevronDown} label={m("next")} onPress={() => onStep(1)} isDisabled={total === 0} />
        </>
      }
      closeLabel={m("close")}
      onClose={onClose}
      className="w-full shrink-0 animate-none shadow-none"
    />
  )
}
