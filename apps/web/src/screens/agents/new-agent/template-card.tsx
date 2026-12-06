// One template in the browse grid: face, role (the title), name, one line and up to three tags. Opaque card; hover and
// focus change only tone and border, so nothing moves when one is picked.
import { AgentFace } from "@zorel/ui"
import type { Ref } from "react"
import { splitMatch, type TemplateView } from "./rules.ts"

/** The text with the query's first match marked. */
export function Marked({ text, query }: { text: string; query: string }) {
  const parts = splitMatch(text, query)
  if (!parts) return <>{text}</>
  return <>{parts[0]}<mark className="na-mark">{parts[1]}</mark>{parts[2]}</>
}

export function TemplateCard({ view, query, active, onOpen, buttonRef }: { view: TemplateView; query: string; active: boolean; onOpen: () => void; buttonRef?: Ref<HTMLButtonElement> }) {
  return (
    <button ref={buttonRef} type="button" className="na-card" tabIndex={active ? 0 : -1} data-nav onClick={onOpen} data-testid={`template-${view.tpl.id}`}>
      <span className="na-card-head">
        <AgentFace name={view.tpl.name} size={32} />
        <span className="na-card-who">
          <span className="na-card-role"><Marked text={view.role} query={query} /></span>
          <span className="na-card-name"><Marked text={view.tpl.name} query={query} /></span>
        </span>
      </span>
      <span className="na-card-line"><Marked text={view.line} query={query} /></span>
      {view.tags.length > 0 && (
        <span className="na-tags">
          {view.tags.slice(0, 3).map((tag) => <span key={tag} className="na-tag">{tag}</span>)}
        </span>
      )}
    </button>
  )
}
