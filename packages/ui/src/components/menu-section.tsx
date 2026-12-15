import type { ReactNode } from "react"
import { cx } from "../cx.ts"

/** A label over a group of rows. */
export function MenuSection({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <li role="presentation" className={cx("zr-context-section px-2 pt-1.5 pb-0.5 text-label leading-label font-semibold text-fg-muted", className)}>
      {children}
    </li>
  )
}
