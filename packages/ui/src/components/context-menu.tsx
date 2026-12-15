import type { MenuEntry } from "@zorel/contracts/artifacts"
import { type FloatingAnchor, FloatingPanel } from "./floating-panel.tsx"
import { MenuList } from "./menu-list.tsx"
import { MenuRow } from "./menu-row.tsx"
import { MenuSection } from "./menu-section.tsx"
import { MenuSeparator } from "./menu-separator.tsx"
import { useListNavigation } from "./use-list-navigation.ts"
import { useEffect, useRef, useState } from "react"
import type { Placement } from "@floating-ui/dom"
import type { ZIcon } from "@zorel/icons"

/** The menu's entries as data (the contract's `MenuEntry`; `Menu` has its own simpler `MenuEntry`). */
export type ContextEntry = MenuEntry

export interface ContextMenuProps {
  /** Where it opens: the pointer (right-click) or an element (a button's menu). */
  at: FloatingAnchor
  placement?: Placement
  entries: readonly MenuEntry[]
  /** The icon of a row by its id (a neutral dot when none): every row has the icon column. */
  iconOf?: (id: string) => ZIcon | undefined
  label: string
  /** The id of the chosen item; the menu closes right after. Danger rows belong last in `entries`. */
  onAction: (id: string) => void
  onClose: () => void
}

type Item = Extract<MenuEntry, { type: "item" }>
const isItem = (entry: MenuEntry): entry is Item => entry.type === "item"

/** A menu at the pointer or a button: arrows, Home, End and typing move, Enter runs, Escape or a press elsewhere closes it. */
export function ContextMenu({ at, placement = "bottom-start", entries, iconOf, label, onAction, onClose }: ContextMenuProps) {
  const list = useRef<HTMLUListElement>(null)
  const items = entries.filter(isItem)
  const [active, setActive] = useState(() => items.findIndex((item) => !item.disabled))
  useEffect(() => {
    list.current?.querySelectorAll<HTMLElement>("button[role=menuitem]")[active]?.focus()
  }, [active])
  const navigate = useListNavigation({ labels: items.map((item) => (item.disabled ? null : item.label)), active, onActive: setActive })
  return (
    <FloatingPanel anchor={at} placement={placement} gap={at instanceof Element ? 4 : 0} onDismiss={onClose} restoreFocus>
      <MenuList label={label} listRef={list} onKeyDown={navigate}>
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
              icon={iconOf?.(entry.id)}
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
    </FloatingPanel>
  )
}
