// What the two catalogs (agent templates, connectors) are made of: the categories beside the cards (a row of chips on a phone),
// a titled group that folds its tail into one last card, and the card itself.
import type { ZIcon } from "@zorel/icons"
import { Button, FilterChip, cx, groupTitleStyles } from "@zorel/ui"
import { type ComponentProps, type ReactNode, type Ref, useEffect, useRef, useState } from "react"

/** A dialog that holds a catalog: its own padding goes, so the bar and the categories run from edge to edge. */
export const CATALOG_DIALOG = "[&_.zr-dialog]:gap-0! [&_.zr-dialog]:p-0!"
/** The side padding of everything in it. */
export const CATALOG_X = "px-6 phone:px-4"

export interface CatalogCategory {
  id: string
  label: string
  count: number
  icon: ZIcon
}

/** `bar`: the search and what sits beside it. The cards are the one part that scrolls. */
export function Catalog({ bar, label, categories, value, onChange, bodyRef, onBodyKeyDown, children }: { bar: ReactNode; label: string; categories: CatalogCategory[]; value: string; onChange: (id: string) => void; bodyRef?: Ref<HTMLDivElement>; onBodyKeyDown?: ComponentProps<"div">["onKeyDown"]; children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cx("flex flex-none items-center gap-2 pb-4 phone:flex-wrap phone:pb-3", CATALOG_X)}>{bar}</div>
      <div className="flex min-h-0 flex-1 border-t border-border phone:flex-col phone:border-t-0">
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings a form's meaning to a filter. */}
        <div role="group" aria-label={label} className="flex w-58 flex-none flex-col gap-0.5 overflow-y-auto border-r border-border p-3 [scrollbar-width:none] phone:w-full phone:flex-row phone:gap-1 phone:overflow-x-auto phone:border-r-0 phone:border-b phone:px-4 phone:pt-0 phone:pb-3">
          {categories.map((c) => (
            <FilterChip key={c.id} label={c.label} count={c.count} icon={c.icon} selected={c.id === value} onPress={() => onChange(c.id)}
              className="flex-none whitespace-nowrap not-phone:h-(--control-h) not-phone:w-full not-phone:px-2.5 not-phone:text-left not-phone:aria-pressed:shadow-none not-phone:[&_.zr-chip-count]:ml-auto" />
          ))}
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: only listens to the arrow keys that bubble up from the cards. */}
        <div ref={bodyRef} onKeyDown={onBodyKeyDown} className={cx("flex min-h-0 min-w-0 flex-1 flex-col gap-7 overflow-y-auto overscroll-contain pt-5 pb-6 phone:pt-4", CATALOG_X)}>{children}</div>
      </div>
    </div>
  )
}

/** Cards a folding group shows before the one that opens the rest. */
export const PREVIEW = 5

export const catalogGridStyles = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,calc(var(--spacing)*65)),1fr))] gap-3"

/** `more`: the group folds. Past the preview, its last card stands for the rest. */
export function CatalogGroup<T>({ title, label = title, items, render, more }: { title?: string | undefined; label?: string | undefined; items: readonly T[]; render: (item: T) => ReactNode; more?: { label: string; hint: (count: number) => string; less: string; lead: (item: T) => ReactNode; testId?: string } | undefined }) {
  const [open, setOpen] = useState(false)
  const grid = useRef<HTMLDivElement>(null)
  // Folding one card behind another of the same size would hide it for nothing.
  const folds = more !== undefined && items.length > PREVIEW + 1
  const folded = folds && !open
  const rest = items.slice(PREVIEW)
  // The card that was pressed is gone: the keyboard goes on from the first one it brought.
  useEffect(() => {
    if (open) grid.current?.children[PREVIEW]?.querySelector("button")?.focus()
  }, [open])
  return (
    <section aria-label={label} className="flex flex-col gap-3">
      {title && (
        <div className="flex min-h-(--control-h-sm) items-center gap-2">
          <h3 className={groupTitleStyles}>{title}</h3>
          <span aria-hidden className="text-small text-fg-muted tabular-nums">{items.length}</span>
          {folds && open && <Button variant="ghost" size="sm" className="-mr-2 ml-auto" onPress={() => setOpen(false)}>{more.less}</Button>}
        </div>
      )}
      <div ref={grid} className={catalogGridStyles}>
        {(folded ? items.slice(0, PREVIEW) : items).map(render)}
        {folded && (
          <CatalogCard title={more.label} sub={more.hint(rest.length)} onOpen={() => setOpen(true)} button={{ "data-testid": more.testId }}
            action={<span className="flex items-center -space-x-2 [&>*]:bg-raised [&>*]:ring-2 [&>*]:ring-surface">{rest.slice(0, 3).map(more.lead)}</span>} />
        )}
      </div>
    </section>
  )
}

/** One entry: its picture, name and a quiet word, what it does, and one action. A press anywhere on the card opens it (the title is the button, stretched over the card); `action` sits above that. */
export function CatalogCard({ lead, title, sub, line, foot, action, onOpen, button, anchor }: { lead?: ReactNode; title: ReactNode; sub?: ReactNode; line?: ReactNode; foot?: ReactNode; action?: ReactNode; onOpen: () => void; button?: ComponentProps<"button"> & { "data-testid"?: string | undefined; "data-nav"?: boolean }; anchor?: string }) {
  return (
    <div data-catalog-card data-anchor={anchor} className="group relative flex min-w-0 flex-col gap-3 rounded-block border border-border bg-surface p-4 text-left text-fg transition-[background-color,border-color] duration-(--dur-fast) ease-out hover:bg-raised has-[[data-open]:focus-visible]:border-border-focus has-[[data-open]:focus-visible]:bg-raised">
      <div className="flex min-w-0 items-center gap-3">
        {lead}
        <div className="flex min-w-0 flex-1 flex-col">
          <button type="button" {...button} data-open onClick={onOpen} className="cursor-default scroll-my-24 border-0 bg-transparent p-0 text-left text-body leading-body font-semibold text-inherit outline-none [font-family:inherit] after:absolute after:inset-0 after:rounded-[inherit]">{title}</button>
          {sub && <span className="flex min-w-0 items-center gap-1 text-small leading-small text-fg-muted">{sub}</span>}
        </div>
        {/* What only draws lets the press through to the card. */}
        {action && <div className="pointer-events-none relative z-1 flex flex-none items-center [&>button]:pointer-events-auto">{action}</div>}
      </div>
      {line && <p className="m-0 line-clamp-3 text-small leading-small text-fg-secondary text-pretty">{line}</p>}
      {foot}
    </div>
  )
}
