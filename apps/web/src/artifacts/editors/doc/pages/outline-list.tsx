// "In this document": the headings of the current page, indented by level; a click scrolls to the heading, and the one the
// reader is in is marked while the page scrolls.
import type { Heading } from "@zorel/doc-core"
import { m } from "../messages"

interface Props {
  headings: readonly Heading[]
  active: string | null
  onGo: (id: string) => void
}

export function OutlineList({ headings, active, onGo }: Props) {
  if (headings.length === 0) return null // a page without headings shows no sub-list
  const base = Math.min(...headings.map((each) => each.level))
  return (
    <ul className="m-0 list-none p-0 pl-5.5" aria-label={m("outlineLabel")}>
      {headings.map((each) => (
        <li key={each.id}>
          <button type="button" className="block min-h-(--control-h-sm) w-full cursor-default rounded-item bg-transparent px-2 py-1 text-left text-small text-fg-secondary outline-none hover:bg-hover data-[active]:font-semibold data-[active]:text-accent-text" data-active={each.id === active || undefined} style={{ paddingLeft: 8 + Math.min(each.level - base, 3) * 12 }} onClick={() => onGo(each.id)}>
            {each.text || m("pageUntitled")}
          </button>
        </li>
      ))}
    </ul>
  )
}
