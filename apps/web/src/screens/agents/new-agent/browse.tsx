// Step 1 of the New agent modal: search and category chips, "Do zero" always first, then the templates (grouped by
// category under "All", one flat list for a chip or a query). Keyboard: ↓ from the search enters the grid, arrows move
// card by card in order (roving tabindex), ↑ from the first card goes back to the search, Enter opens.
import { AGENT_TEMPLATES, TEMPLATE_CATEGORIES, type TemplateCategory } from "@zorel/client"
import { t, type MessageKey } from "@zorel/i18n"
import { Button, EmptyState, SearchField, Segmented } from "@zorel/ui"
import { Plus } from "lucide-react"
import { type KeyboardEvent, useMemo, useRef, useState } from "react"
import { CATALOG } from "../../settings/sections-b/rules/connectors"
import { groupsOf, type TemplateView } from "./rules.ts"
import { TemplateCard } from "./template-card.tsx"

const connectorName = (id: string) => CATALOG.find((c) => c.id === id)?.name ?? id

/** Every template with its role, line and tags in the person's language. */
export function templateViews(): TemplateView[] {
  return AGENT_TEMPLATES.map((tpl) => ({
    tpl,
    role: t(tpl.role as MessageKey),
    line: t(tpl.line as MessageKey),
    tags: [
      ...tpl.connectors.map(connectorName),
      ...(tpl.browser ? [t("newAgent.form.browser")] : []),
      ...(tpl.access === "ask" ? [t("newAgent.tag.ask")] : []),
      ...(tpl.knowledge === "write" ? [t("newAgent.tag.pages")] : [])
    ]
  }))
}

/** The arrow keys' step through the cards, in order. */
const STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

export function Browse({ query, onQuery, category, onCategory, onScratch, onTemplate }: {
  query: string
  onQuery: (q: string) => void
  category: TemplateCategory | "all"
  onCategory: (c: TemplateCategory | "all") => void
  onScratch: (text: string) => void
  onTemplate: (view: TemplateView) => void
}) {
  const views = useMemo(templateViews, [])
  const groups = groupsOf(views, TEMPLATE_CATEGORIES, category, query)
  const count = groups.reduce((n, g) => n + g.items.length, 0)
  const [active, setActive] = useState(0)
  const grid = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  const focusAt = (i: number) => {
    const items = grid.current?.querySelectorAll<HTMLElement>("[data-nav]") ?? []
    const at = Math.max(0, Math.min(items.length - 1, i))
    setActive(at)
    items[at]?.focus()
  }
  const onGridKey = (e: KeyboardEvent) => {
    const step = STEP[e.key]
    if (step === undefined) return
    e.preventDefault()
    if (step < 0 && active === 0) return search.current?.focus()
    focusAt(active + step)
  }
  const chips = [{ id: "all", label: t("newAgent.all") }, ...TEMPLATE_CATEGORIES.map((c) => ({ id: c, label: t(`templates.cat.${c}`) }))]
  let index = 0 // the card's place in keyboard order (Do zero is 0)
  return (
    <>
      <div className="na-toolbar">
        <SearchField
          label={t("newAgent.search")}
          value={query}
          onChange={(q) => (onQuery(q), setActive(0))}
          inputRef={search}
          autoFocus
          className="na-search"
          onKeyDown={(e) => e.key === "ArrowDown" && (e.preventDefault(), focusAt(0))}
        />
        <div className="na-chips">
          <Segmented label={t("newAgent.categories")} value={category} onChange={(id) => (onCategory(id as TemplateCategory | "all"), setActive(0))} options={chips} />
        </div>
      </div>
      <div className="na-body" ref={grid} onKeyDown={onGridKey}>
        <button type="button" className="na-scratch" tabIndex={active === 0 ? 0 : -1} data-nav onClick={() => onScratch(query.trim())} data-testid="scratch">
          <span className="na-scratch-tile" aria-hidden><Plus size={18} /></span>
          <span className="na-scratch-text">
            <span className="na-scratch-title">{t("newAgent.scratch.title")}</span>
            <span className="na-scratch-line">{t("newAgent.scratch.line")}</span>
          </span>
          <span className="zr-button zr-button-secondary zr-size-sm na-scratch-go" aria-hidden>{t("newAgent.scratch.start")}</span>
        </button>
        {count === 0 ? (
          <EmptyState
            compact
            scene="agents"
            title={t("newAgent.empty.title", { query: query.trim() })}
            hint={t("newAgent.empty.hint")}
            action={<Button variant="primary" onPress={() => onScratch(query.trim())}>{t("newAgent.empty.action", { query: query.trim() })}</Button>}
          />
        ) : (
          groups.map((group) => (
            <section key={group.category ?? "flat"} className="na-group" aria-label={group.category ? t(`templates.cat.${group.category}`) : t("newAgent.title")}>
              {group.category && (
                <h3 className="na-group-title">{t(`templates.cat.${group.category}`)}<span className="na-group-count">{group.items.length}</span></h3>
              )}
              <div className="na-grid">
                {group.items.map((view) => {
                  const at = ++index
                  return <TemplateCard key={view.tpl.id} view={view} query={query} active={active === at} onOpen={() => onTemplate(view)} />
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </>
  )
}
