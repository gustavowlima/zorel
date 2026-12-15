import type { ReactNode } from "react"
import { cx } from "../cx.ts"

/** The bottom of a menu panel: a rule, then actions (Buttons) aligned to the end. */
export function MenuFooter({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <li role="presentation" className={cx("zr-menu-footer mt-1 flex justify-end gap-1 border-t border-border px-0.5 pt-1.5 pb-0.5", className)}>
      {children}
    </li>
  )
}
