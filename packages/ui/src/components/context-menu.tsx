import type { MenuEntry } from "@zorel/contracts/artifacts"

/** The menu's entries as data (the contract's `MenuEntry`; `Menu` has its own simpler `MenuEntry`). */
export type ContextEntry = MenuEntry
import { useEffect, useRef, type ReactNode } from "react"

/** A row of a context menu: a button that is the menu item. Arrow keys are handled by the list around it. */
export function MenuItem({ children, shortcut, danger, disabled, onPress }: { children: ReactNode; shortcut?: string; danger?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <li role="none">
      <button role="menuitem" type="button" disabled={disabled} className={`zr-menu-item zr-context-item${danger ? " zr-danger" : ""}`} onClick={onPress}>
        <span className="zr-menu-label">{children}</span>
        {shortcut && <kbd className="zr-context-keys">{shortcut}</kbd>}
      </button>
    </li>
  )
}

export function MenuSeparator() {
  return <li role="separator" className="zr-context-sep" />
}

export function MenuSection({ children }: { children: ReactNode }) {
  return (
    <li role="presentation" className="zr-context-section">
      {children}
    </li>
  )
}

export interface ContextMenuProps {
  /** Pointer position, in viewport pixels. */
  x: number
  y: number
  entries: readonly MenuEntry[]
  label: string
  /** The id of the chosen item; the menu closes right after. Danger rows belong last in `entries`. */
  onAction: (id: string) => void
  onClose: () => void
}

const ROW = 36

/** A menu at the pointer (right-click): arrows move, Enter runs, Escape or a press elsewhere closes it. */
export function ContextMenu({ x, y, entries, label, onAction, onClose }: ContextMenuProps) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus()
    const away = (event: Event) => !list.current?.contains(event.target as Node) && onClose()
    window.addEventListener("pointerdown", away)
    window.addEventListener("blur", onClose)
    return () => {
      window.removeEventListener("pointerdown", away)
      window.removeEventListener("blur", onClose)
    }
  }, [onClose])
  const move = (event: React.KeyboardEvent, step: number) => {
    event.preventDefault()
    const buttons = [...(list.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLElement)
    buttons[(at + step + buttons.length) % buttons.length]?.focus()
  }
  return (
    <ul
      ref={list}
      role="menu"
      aria-label={label}
      className="zr-popover zr-context"
      style={{ left: Math.min(x, window.innerWidth - 220), top: Math.min(y, window.innerHeight - entries.length * ROW - 16) }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose()
        if (event.key === "ArrowDown") move(event, 1)
        if (event.key === "ArrowUp") move(event, -1)
      }}
    >
      {entries.map((entry, i) =>
        entry.type === "separator" ? (
          <MenuSeparator key={`sep-${i}`} />
        ) : entry.type === "section" ? (
          <MenuSection key={`sec-${entry.label}`}>{entry.label}</MenuSection>
        ) : (
          <MenuItem
            key={entry.id}
            shortcut={entry.shortcut}
            danger={entry.danger}
            disabled={entry.disabled}
            onPress={() => {
              onClose()
              onAction(entry.id)
            }}
          >
            {entry.label}
          </MenuItem>
        )
      )}
    </ul>
  )
}
