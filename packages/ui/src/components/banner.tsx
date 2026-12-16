import type { ReactNode } from "react"
import { cva } from "class-variance-authority"
import { Close } from "@zorel/icons"
import { Button, IconButton } from "./button.tsx"
import { cx } from "../cx.ts"

const bannerStyles = cva("zr-banner flex items-center justify-between gap-3 border-b px-4 py-2 text-small text-fg-secondary", {
  variants: { tone: { info: "border-accent-line bg-accent-faint", warning: "zr-banner-warning border-warning bg-warning-soft" } },
  defaultVariants: { tone: "info" }
})

/** An in-panel notice line with one optional action ("You are viewing the version from…"). Not a toast: it stays until the state changes, or is dismissed where that is offered. */
export function Banner({ children, action, onAction, dismissLabel, onDismiss, tone = "info", className }: { children: ReactNode; action?: string; onAction?: () => void; dismissLabel?: string; onDismiss?: () => void; tone?: "info" | "warning"; className?: string }) {
  return (
    <div role="status" className={cx(bannerStyles({ tone }), className)}>
      <span className="zr-banner-text">{children}</span>
      {(action || onDismiss) && (
        <span className="flex flex-none items-center gap-1">
          {action && (
            <Button variant="link" size="sm" onPress={onAction}>
              {action}
            </Button>
          )}
          {onDismiss && <IconButton icon={Close} label={dismissLabel ?? ""} onPress={onDismiss} />}
        </span>
      )}
    </div>
  )
}
