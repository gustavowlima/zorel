import type { ReactNode } from "react"
import { cx } from "../cx.ts"
import { menuSectionStyles } from "./looks.ts"

/** A group of rows inside a `MenuList`, with its heading; every group but the first starts with the menus' divider. */
export function MenuGroup({ label, children, className }: { label?: string | undefined; children: ReactNode; className?: string }) {
  return (
    <li role="presentation" className={cx("group/menu-group list-none", className)}>
      <div aria-hidden className="zr-context-sep mx-2 my-1.5 border-t border-border-strong group-first/menu-group:hidden" />
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls; this is a group of menu rows */}
      <ul role="group" aria-label={label} className="m-0 flex list-none flex-col gap-0.5 p-0">
        {label && <li role="presentation" className={menuSectionStyles}>{label}</li>}
        {children}
      </ul>
    </li>
  )
}
