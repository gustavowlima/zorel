// What the sheet and the table editors share around their grids. Tokens only.
import type { ReactNode } from "react"
import { cx } from "@zorel/ui"

/** A control at the corner of an editor panel: concentric with the panel's radius minus its border and the 8px inset. */
export const CORNER = "rounded-[calc(var(--radius-panel)-var(--inset-card)-1px)]"

/** The editor's last failed write, under its toolbar; a click dismisses it. */
export function ErrorStrip({ children, onDismiss, className }: { children: ReactNode; onDismiss: () => void; className?: string }) {
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the click is a shortcut to dismiss; role="alert" announces the strip and the next successful write clears it.
    <div role="alert" className={cx("mx-3 mb-2 cursor-default rounded-item bg-danger-soft px-2.5 py-1.5 text-small text-fg", className)} onClick={onDismiss}>
      {children}
    </div>
  )
}
