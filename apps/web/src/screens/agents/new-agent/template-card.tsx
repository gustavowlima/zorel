// One template of the catalog: face, role (the title), name, one line, and what it works with.
import { AgentFace } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { CatalogCard } from "../../../components/catalog"
import { LogoTile, logoOf } from "../../../components/logo-tile"
import { splitMatch, type TemplateView } from "./rules"

/** The text with the query's first match marked. */
export function Marked({ text, query }: { text: string; query: string }) {
  const parts = splitMatch(text, query)
  if (!parts) return <>{text}</>
  return <>{parts[0]}<mark className="rounded-tag bg-accent-soft text-inherit">{parts[1]}</mark>{parts[2]}</>
}

const TAG = "inline-flex h-6 items-center gap-1.5 rounded-tag bg-control px-2 text-label text-fg-secondary"

export function TemplateCard({ view, query, active, onOpen }: { view: TemplateView; query: string; active: boolean; onOpen: () => void }) {
  return (
    <CatalogCard
      lead={<AgentFace name={view.tpl.name} color={view.color} size={40} />}
      title={<Marked text={view.role} query={query} />}
      sub={<Marked text={view.tpl.name} query={query} />}
      line={<Marked text={view.line} query={query} />}
      action={<span aria-hidden className="grid size-(--control-h-sm) place-items-center rounded-control-sm bg-control text-fg-muted transition-colors duration-(--dur-fast) group-hover:text-fg"><Plus size={16} /></span>}
      foot={view.tags.length > 0 && (
        <span className="mt-auto flex flex-wrap gap-1.5">
          {view.tags.slice(0, 2).map((tag) => (
            <span key={tag} className={TAG}>
              {logoOf("connectors", [tag]) && <LogoTile kind="connectors" name={tag} className="-ml-0.5 grid size-4 flex-none place-items-center rounded-[4px]" />}
              {tag}
            </span>
          ))}
          {view.tags.length > 2 && <span className={TAG} title={view.tags.slice(2).join(", ")}>+{view.tags.length - 2}</span>}
        </span>
      )}
      onOpen={onOpen}
      button={{ tabIndex: active ? 0 : -1, "data-nav": true, "data-testid": `template-${view.tpl.id}` }}
    />
  )
}
