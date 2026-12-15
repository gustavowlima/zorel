// Step 1 of the New agent modal: search and category chips, "Do zero" always first, then the templates (grouped by
// category under "All", one flat list for a chip or a query). Keyboard: ↓ from the search enters the grid, arrows move
// card by card in order (roving tabindex), ↑ from the first card goes back to the search, Enter opens.
import { AGENT_TEMPLATES, TEMPLATE_CATEGORIES, type TemplateCategory } from "@zorel/client"
import { t, type MessageKey } from "@zorel/i18n"
import { Button, EmptyState, SearchField, Segmented, buttonStyles, cx } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { type KeyboardEvent, useMemo, useRef, useState } from "react"
import { CATALOG } from "../../settings/sections-b/rules/connectors"
import { Body, Group, pickStyles } from "./parts.tsx"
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
      <div className="flex items-center gap-3 border-b border-border px-6 pb-4 max-[720px]:flex-wrap">
        <SearchField
          label={t("newAgent.search")}
          value={query}
          onChange={(q) => (onQuery(q), setActive(0))}
          inputRef={search}
          autoFocus
          className="min-w-40 shrink basis-60 grow-0 max-[720px]:basis-full"
          onKeyDown={(e) => e.key === "ArrowDown" && (e.preventDefault(), focusAt(0))}
        />
        <div className="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&_.zr-segmented]:ml-auto [&_.zr-segmented]:flex-none">
          <Segmented label={t("newAgent.categories")} value={category} onChange={(id) => (onCategory(id as TemplateCategory | "all"), setActive(0))} options={chips} />
        </div>
      </div>
      <Body ref={grid} onKeyDown={onGridKey}>
        <button type="button" className={pickStyles("scratch")} tabIndex={active === 0 ? 0 : -1} data-nav onClick={() => onScratch(query.trim())} data-testid="scratch">
          <span className="grid size-10 flex-none place-items-center rounded-item bg-control" aria-hidden><Plus size={20} /></span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-semibold">{t("newAgent.scratch.title")}</span>
            <span className="text-body-sm text-fg-secondary">{t("newAgent.scratch.line")}</span>
          </span>
          <span className={cx(buttonStyles({ variant: "secondary", size: "sm" }), "pointer-events-none flex-none")} aria-hidden>{t("newAgent.scratch.start")}</span>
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
            <Group key={group.category ?? "flat"} count={group.items.length} label={group.category ? t(`templates.cat.${group.category}`) : t("newAgent.title")} {...(group.category ? { title: t(`templates.cat.${group.category}`) } : {})}>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(calc(var(--spacing)*65),1fr))] gap-3">
                {group.items.map((view) => {
                  const at = ++index
                  return <TemplateCard key={view.tpl.id} view={view} query={query} active={active === at} onOpen={() => onTemplate(view)} />
                })}
              </div>
            </Group>
          ))
        )}
      </Body>
    </>
  )
}
