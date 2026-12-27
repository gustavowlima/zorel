import type { ComponentProps, ReactNode } from "react"
import { Close, Info, Warning, type ZIcon } from "@zorel/icons"
import { Button, IconButton } from "./button"
import { cx } from "../cx"

type Tone = "info" | "warning"

const ICON: Record<Tone, ZIcon> = { info: Info, warning: Warning }
// The state's colour is on the icon only: the notice itself is as neutral as what is around it.
const INK: Record<Tone, string> = { info: "text-accent-text", warning: "text-warning" }
const TILE: Record<Tone, string> = { info: "bg-accent-faint", warning: "bg-warning-soft" }

export interface BannerProps {
  children: ReactNode
  /** A card of its own on a page (an offer, a step that is missing), instead of a line across the top of a panel. */
  card?: boolean
  /** Over the text, in a card: what it is about. */
  title?: string
  /** Says the subject; without it, the tone's icon. */
  icon?: ZIcon
  action?: string
  /** The action's weight, when it is the one next step of the page. */
  actionVariant?: ComponentProps<typeof Button>["variant"]
  onAction?: () => void
  dismissLabel?: string
  onDismiss?: () => void
  tone?: Tone
  className?: string
}

/** A notice in its place, with one optional action ("You are viewing the version from…"). Not a toast: it stays until the state changes, or is dismissed where that is offered. */
export function Banner({ children, card = false, title, icon, action, actionVariant, onAction, dismissLabel, onDismiss, tone = "info", className }: BannerProps) {
  const Icon = icon ?? ICON[tone]
  return (
    <div role="status" data-tone={tone} className={cx("zr-banner flex flex-none items-center bg-surface phone:flex-wrap", card ? "gap-3 rounded-card border border-border px-3.5 py-3" : "gap-2.5 border-b border-border px-4 py-2", className)}>
      <span className={cx("grid flex-none place-items-center", INK[tone], card && "size-7 rounded-tag", card && TILE[tone])} aria-hidden><Icon size={16} /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 phone:basis-48">
        {title && <strong className="text-body-sm font-medium text-fg">{title}</strong>}
        <span className={cx("zr-banner-text text-small text-pretty", title ? "text-fg-muted" : "text-fg-secondary")}>{children}</span>
      </span>
      {(action || onDismiss) && (
        <span className="ml-auto flex flex-none items-center gap-1">
          {action && <Button variant={actionVariant ?? (card ? "secondary" : "link")} size="sm" onPress={onAction}>{action}</Button>}
          {onDismiss && <IconButton icon={Close} label={dismissLabel ?? ""} className="text-fg-muted" onPress={onDismiss} />}
        </span>
      )}
    </div>
  )
}
