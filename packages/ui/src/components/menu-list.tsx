import { cx } from "../cx"
import { menuScrollStyles } from "./looks"
import type { KeyboardEventHandler, ReactNode, Ref } from "react"

export interface MenuListProps {
  /** The list's DOM id (a combobox's `aria-controls`). */
  id?: string
  label: string
  /** "menu" for actions, "listbox" for a pick, "group" for a panel that mixes rows with fields (a filter). */
  role?: "menu" | "listbox" | "group"
  listRef?: Ref<HTMLUListElement>
  onKeyDown?: KeyboardEventHandler<HTMLUListElement>
  children: ReactNode
  className?: string
}

/** The list inside a floating panel: rows, sections and separators. The panel scrolls. */
export function MenuList({ id, label, role = "menu", listRef, onKeyDown, children, className }: MenuListProps) {
  return (
    <ul id={id} ref={listRef} role={role} aria-label={label} className={cx("zr-menu-list m-0 flex min-h-0 list-none flex-col gap-0.5 p-0", menuScrollStyles, className)} onKeyDown={onKeyDown}>
      {children}
    </ul>
  )
}
