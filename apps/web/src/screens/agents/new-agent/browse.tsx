// Step 1 of the New agent modal: search and category chips, "Do zero" always first, then the templates (grouped by
// category under "All", one flat list for a chip or a query). Keyboard: ↓ from the search enters the grid, arrows move
// card by card in order (roving tabindex), ↑ from the first card goes back to the search, Enter opens.
import { AGENT_TEMPLATES, TEMPLATE_CATEGORIES, type TemplateCategory } from "@zorel/client"
import { t, type MessageKey } from "@zorel/i18n"
import { Button, EmptyState, HUES, IconButton, SearchField, Segmented, Select } from "@zorel/ui"
import { Download } from "@zorel/icons"
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "react-router"
import { CATALOG } from "../../settings/sections-b/rules/connectors"
import { Body, Group } from "./parts"
import { groupsOf, type TemplateView } from "./rules"
import { TemplateCard } from "./template-card"

const connectorName = (id: string) => CATALOG.find((c) => c.id === id)?.name ?? id

/** Every template with its role, line and tags in the person's language. */
export function templateViews(): TemplateView[] {
  // Assign before filtering so search and categories never recolour a template.
  return AGENT_TEMPLATES.map((tpl, index) => ({
    tpl,
    color: HUES[index % HUES.length]!,
    role: t(tpl.role as MessageKey),
    line: t(tpl.line as MessageKey),
    tags: [
      ...tpl.connectors.map(connectorName),
      ...(tpl.browser ? [t("newAgent.form.browser")] : []),
      ...(tpl.access === "ask" ? [t("access.ask")] : []),
      ...(tpl.knowledge === "write" ? [t("newAgent.tag.pages")] : [])
    ]
  }))
}

/** `?template=<id>`: the template picked outside the modal, so it opens already configured. */
export const TEMPLATE_PARAM = "template"

/** The arrow keys' step through the cards, in order. */
const STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

export function Browse({ query, onQuery, category, onCategory, onScratch, onTemplate, onImport }: {
  query: string
  onQuery: (q: string) => void
  category: TemplateCategory | "all"
  onCategory: (c: TemplateCategory | "all") => void
  onScratch: (text: string) => void
  onTemplate: (view: TemplateView) => void
  onImport: () => void
}) {
  const views = useMemo(templateViews, [])
  // Used once: the parameter goes away, so "Back" lands on the catalog.
  const [params, setParams] = useSearchParams()
  const asked = params.get(TEMPLATE_PARAM)
  const used = useRef(false)
  useEffect(() => {
    if (asked === null || used.current) return
    used.current = true
    const next = new URLSearchParams(params)
    next.delete(TEMPLATE_PARAM)
    setParams(next, { replace: true })
    const view = views.find((v) => v.tpl.id === asked)
    if (view) onTemplate(view)
  }, [asked])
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
  const chooseCategory = (id: string) => {
    onCategory(id as TemplateCategory | "all")
    setActive(0)
    if (grid.current) grid.current.scrollTop = 0
  }
  const chips = [{ id: "all", label: t("newAgent.all") }, ...TEMPLATE_CATEGORIES.map((c) => ({ id: c, label: t(`templates.cat.${c}`) }))]
  let index = -1 // the card's place in keyboard order
  return (
    <>
      <div className="flex flex-col gap-3 border-b border-border px-6 pb-4 max-[600px]:px-4">
        <div className="flex items-center gap-2">
          <SearchField
            label={t("newAgent.search")}
            value={query}
            onChange={(q) => { onQuery(q); setActive(0); if (grid.current) grid.current.scrollTop = 0 }}
            inputRef={search}
            autoFocus
            className="min-w-0 flex-1"
            onKeyDown={(e) => e.key === "ArrowDown" && (e.preventDefault(), focusAt(0))}
          />
          <IconButton className="min-[520px]:hidden" size="md" icon={Download} label={t("newAgent.import")} onPress={onImport} />
          <Button className="max-[520px]:hidden" variant="ghost" onPress={onImport}><Download size={16} aria-hidden />{t("newAgent.import")}</Button>
        </div>
        <div className="max-[800px]:hidden [&_.zr-segmented]:w-full [&_.zr-segment]:flex-1 [&_.zr-segment]:justify-center">
          <Segmented label={t("newAgent.categories")} value={category} onChange={chooseCategory} options={chips} />
        </div>
        <div className="min-[800px]:hidden [&_.zr-select-trigger]:w-full">
          <Select label={t("newAgent.categories")} value={category} onChange={chooseCategory} options={chips} />
        </div>
      </div>
      <Body ref={grid} onKeyDown={onGridKey}>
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
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,calc(var(--spacing)*65)),1fr))] gap-3">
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
