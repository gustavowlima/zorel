import type { ReactNode } from "react"
import { Button } from "./button.tsx"

/** An in-panel notice line with one optional action ("You are viewing the version from…"). Not a toast: it stays until the state changes. */
export function Banner({ children, action, onAction, tone = "info" }: { children: ReactNode; action?: string; onAction?: () => void; tone?: "info" | "warning" }) {
  return (
    <div role="status" className={`zr-banner zr-banner-${tone}`}>
      <span className="zr-banner-text">{children}</span>
      {action && (
        <Button variant="link" size="sm" onPress={onAction}>
          {action}
        </Button>
      )}
    </div>
  )
}
