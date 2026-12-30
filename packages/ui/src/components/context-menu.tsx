import type { MenuEntry } from "@zorel/contracts/artifacts"
import { type FloatingAnchor, FloatingPanel } from "./floating-panel"
import { actionIcon, apart } from "./menu-entries"
import { MenuList } from "./menu-list"
import { MenuRow } from "./menu-row"
import { MenuSection } from "./menu-section"
import { MenuSeparator } from "./menu-separator"
import { Sheet, usePhone } from "./sheet"
import { useListNavigation } from "./use-list-navigation"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { Placement } from "@floating-ui/dom"
import type { ZIcon } from "@zorel/icons"

/** The menu's entries as data (the contract's `MenuEntry`; `Menu` has its own simpler `MenuEntry`). */
export type ContextEntry = MenuEntry

export interface ContextMenuProps {
  /** Where it opens: the pointer (right-click) or an element (a button's menu). */
  at: FloatingAnchor
  placement?: Placement
  entries: readonly MenuEntry[]
  /** The icon of a row by its id, before the table of common actions (a neutral dot when neither has one): every row has the icon column. */
  iconOf?: (id: string) => ZIcon | undefined
  label: string
  /** The id of the chosen item; the menu closes right after. Danger rows belong last in `entries`. */
  onAction: (id: string) => void
  onClose: () => void
}

type Item = Extract<MenuEntry, { type: "item" }>
const isItem = (entry: MenuEntry): entry is Item => entry.type === "item"

/** A menu at the pointer or a button: arrows, Home, End and typing move, Enter runs, Escape or a press elsewhere closes it. */
export function ContextMenu({ at, placement = "bottom-start", entries: given, iconOf, label, onAction, onClose }: ContextMenuProps) {
  const list = useRef<HTMLUListElement>(null)
  const entries = apart(given)
  const phone = usePhone()
  useLayoutEffect(() => {
    const menu = list.current
    const panel = menu?.parentElement
    if (phone || !menu || !panel) return // a sheet has one column and scrolls
    const fit = () => {
      menu.style.width = ""
      menu.style.columnCount = ""
      menu.removeAttribute("data-compact")
      if (panel.scrollHeight <= panel.clientHeight) return
      menu.setAttribute("data-compact", "")
      if (panel.scrollHeight <= panel.clientHeight) return
      // Keep the natural label width in every column and let the browser balance the rows.
      const width = menu.offsetWidth
      const gap = parseFloat(getComputedStyle(menu).columnGap)
      const limit = parseFloat(getComputedStyle(panel).maxWidth)
      for (let columns = 2; columns <= entries.length; columns++) {
        const next = width * columns + gap * (columns - 1)
        if (next + panel.offsetWidth - menu.offsetWidth > limit) break
        menu.style.width = `${next}px`
        menu.style.columnCount = String(columns)
        if (panel.scrollHeight <= panel.clientHeight) break
      }
    }
    fit()
    window.addEventListener("resize", fit)
    return () => window.removeEventListener("resize", fit)
  }, [given, phone])
  const items = entries.filter(isItem)
  const [active, setActive] = useState(() => items.findIndex((item) => !item.disabled))
  useEffect(() => {
    list.current?.querySelectorAll<HTMLElement>("button[role=menuitem]")[active]?.focus()
  }, [active])
  const navigate = useListNavigation({ labels: items.map((item) => (item.disabled ? null : item.label)), active, onActive: setActive })
  const menu = (
    <MenuList className="flex-none gap-x-3 overflow-visible [--card-pad:0px] data-[compact]:block data-[compact]:[--menu-row-h:var(--control-h-xs)] data-[compact]:[&_.zr-context-sep]:my-0.5 [&>li]:break-inside-avoid [&_kbd]:whitespace-nowrap" label={label} listRef={list} onKeyDown={navigate}>
      {entries.map((entry, i) =>
        entry.type === "separator" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: separators have no id; their place in the entries is their identity
          <MenuSeparator key={`sep-${i}`} />
        ) : entry.type === "section" ? (
          <MenuSection key={`sec-${entry.label}`}>{entry.label}</MenuSection>
        ) : (
          <MenuRow
            key={entry.id}
            label={entry.label}
            icon={iconOf?.(entry.id) ?? actionIcon(entry.id)}
            shortcut={entry.shortcut}
            tone={entry.danger ? "danger" : "default"}
            disabled={entry.disabled}
            onHover={() => setActive(items.indexOf(entry))}
            onPress={() => {
              onClose()
              onAction(entry.id)
            }}
          />
        )
      )}
    </MenuList>
  )
  if (phone) return <Sheet isOpen onOpenChange={(open) => !open && onClose()}>{menu}</Sheet>
  return (
    <FloatingPanel fitViewport className="p-1 w-max min-w-[min(13.5rem,calc(100vw-1rem))]" anchor={at} placement={placement} gap={at instanceof Element ? 4 : 0} onDismiss={onClose} restoreFocus>
      {menu}
    </FloatingPanel>
  )
}
