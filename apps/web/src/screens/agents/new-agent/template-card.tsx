// One template in the browse grid: face, role (the title), name, one line and up to three tags. Opaque card; hover and
// focus change only tone and border, so nothing moves when one is picked.
import { AgentFace } from "@zorel/ui"
import type { Ref } from "react"
import { pickStyles } from "./parts.tsx"
import { splitMatch, type TemplateView } from "./rules.ts"

/** The text with the query's first match marked. */
export function Marked({ text, query }: { text: string; query: string }) {
  const parts = splitMatch(text, query)
  if (!parts) return <>{text}</>
  return <>{parts[0]}<mark className="rounded-tag bg-accent-soft text-inherit">{parts[1]}</mark>{parts[2]}</>
}

export function TemplateCard({ view, query, active, onOpen, buttonRef }: { view: TemplateView; query: string; active: boolean; onOpen: () => void; buttonRef?: Ref<HTMLButtonElement> }) {
  return (
    <button ref={buttonRef} type="button" className={pickStyles("card")} tabIndex={active ? 0 : -1} data-nav onClick={onOpen} data-testid={`template-${view.tpl.id}`}>
      <span className="flex min-w-0 items-center gap-2.5">
        <AgentFace name={view.tpl.name} color="var(--color-text-muted)" size={32} />
        <span className="flex min-w-0 flex-col">
          <span className="font-semibold text-balance"><Marked text={view.role} query={query} /></span>
          <span className="text-small text-fg-dim"><Marked text={view.tpl.name} query={query} /></span>
        </span>
      </span>
      <span className="line-clamp-2 text-body-sm leading-small text-fg-secondary text-pretty"><Marked text={view.line} query={query} /></span>
      {view.tags.length > 0 && (
        <span className="mt-auto flex flex-wrap gap-1.5">
          {view.tags.slice(0, 2).map((tag) => <span key={tag} className="inline-flex h-5 items-center rounded-tag bg-control px-2 text-small-sm text-fg-secondary">{tag}</span>)}
          {view.tags.length > 2 && <span className="inline-flex h-5 items-center px-1 text-small-sm text-fg-dim">+{view.tags.length - 2}</span>}
        </span>
      )}
    </button>
  )
}
