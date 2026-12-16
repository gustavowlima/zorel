import type { ReactNode } from "react"
import { cx } from "../cx"
import { menuSectionStyles } from "./looks"

/** A label over a group of rows. */
export function MenuSection({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <li role="presentation" className={cx(menuSectionStyles, className)}>
      {children}
    </li>
  )
}
