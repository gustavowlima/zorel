import { cx } from "../cx.ts"
import { menuScrollStyles } from "./looks.ts"
import type { KeyboardEventHandler, ReactNode, Ref } from "react"

export interface MenuListProps {
  label: string
  /** "menu" for actions, "listbox" for a pick, "group" for a panel that mixes rows with fields (a filter). */
  role?: "menu" | "listbox" | "group"
  listRef?: Ref<HTMLUListElement>
  onKeyDown?: KeyboardEventHandler<HTMLUListElement>
  children: ReactNode
  className?: string
}

/** The list inside a floating panel: rows, sections and separators. The panel scrolls. */
export function MenuList({ label, role = "menu", listRef, onKeyDown, children, className }: MenuListProps) {
  return (
    <ul ref={listRef} role={role} aria-label={label} className={cx("zr-menu-list m-0 flex min-h-0 list-none flex-col gap-0.5 p-0", menuScrollStyles, className)} onKeyDown={onKeyDown}>
      {children}
    </ul>
  )
}
