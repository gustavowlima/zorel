// The pieces the steps share: a card of rows, one row (a tile, the name and a small "Optional" pill, what it says under it,
// a control at the end), the "Allowed / Connected / Ready" badge, and the small text styles of the first run.
import { t } from "@zorel/i18n"
import { Check } from "@zorel/icons"
import { cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"

/** The step's content column under its headline. */
export const BODY = "mt-9 w-full max-w-130"
/** The first run's small caption and its quiet variants. */
export const CAPTION = "text-small leading-small text-fg-muted"
/** A line of reassurance under a card (an icon may lead it). */
export const NOTE = "mt-3.5 mb-0 flex items-center justify-center gap-2 text-small text-fg-muted"
/** What scrolls between the step pill and the footer, which stay put. */
export const SCROLL = "relative z-2 flex min-h-0 w-full flex-1 flex-col items-center overflow-auto px-6 pt-24 pb-35 *:shrink-0"

/** A bordered card on the first run's black frame. */
export const ONB_CARD = "w-full overflow-hidden rounded-card border border-border-strong bg-surface"
/** The pill-shaped field of the first run: the blue ring it always wears is its focus. */
const FIELD = "h-13 w-full rounded-item border-0 bg-hover px-5.5 font-[inherit] text-title font-medium text-fg caret-accent outline-none"
export const ONB_FIELD = cx(FIELD, "inset-ring-1 inset-ring-accent ring-4 ring-accent-soft")
/** The same field beside other things to pick (the first agent's step): the blue ring is its focus, not its look. */
export const ONB_FIELD_CALM = cx(FIELD, "inset-ring-1 inset-ring-border-strong focus:inset-ring-accent focus:ring-4 focus:ring-accent-soft")
/** A small key or code chip in running text. */
export const CHIP = "rounded-tag bg-hover px-1.5 py-px font-[inherit] text-small text-fg-secondary"

/** A card of rows; a hairline sits between them, inset 16px on both sides. */
export function CardRows({ children }: { children: ReactNode }) {
  return <div className={cx(ONB_CARD, "[&>*+*]:before:absolute [&>*+*]:before:inset-x-4 [&>*+*]:before:top-0 [&>*+*]:before:h-px [&>*+*]:before:bg-border [&>*+*]:before:content-['']")}>{children}</div>
}

/** One row's frame: its content in a line, 58px at least. */
export function RowFrame({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} data-row className={cx("relative flex min-h-14.5 items-center gap-3 py-2.5 pr-3.5 pl-4", className)} />
}

export function Row({ tile, title, optional, hint, control }: { tile: ReactNode; title: string; optional?: boolean; hint?: string; control?: ReactNode }) {
  return (
    <RowFrame>
      {tile}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 font-medium">
          {title}
          {optional && <span className="rounded-tag bg-hover px-1.5 text-label font-semibold text-fg-muted">{t("firstRun.permOptional")}</span>}
        </div>
        {hint && <div className={CAPTION}>{hint}</div>}
      </div>
      {control}
    </RowFrame>
  )
}

/** A tile with the provider's initial (the brand marks are not part of this build). `light` is a white tile with a black letter. */
export function Tile({ children, color, light = false }: { children: ReactNode; color?: string; light?: boolean }) {
  return (
    <span
      className={cx("inline-flex size-8.5 flex-none items-center justify-center rounded-item bg-hover font-semibold text-fg-secondary", color && "text-on-accent", light && "bg-logo-tile text-frame")}
      style={color && !light ? { background: color } : undefined}
      data-light={light || undefined}
      aria-hidden
    >
      {children}
    </span>
  )
}

export function OkBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-small font-medium text-success">
      <span className="inline-flex size-5 items-center justify-center rounded-full bg-success-soft" aria-hidden><Check size={11} /></span>
      {label}
    </span>
  )
}

/** The step's picture above its headline. */
export function Hero({ column, children }: { column?: boolean; children?: ReactNode }) {
  return <div className={cx("flex items-center justify-center", column ? "h-32 flex-col gap-2.5" : "h-40")}>{children}</div>
}

/** A small mock window on the first run (a notification, a task list): an outlined frame, only drawn. */
export const MOCK = "relative h-37.5 w-85 overflow-hidden rounded-tile border border-border-strong bg-canvas text-label"

/** A mock's pill button ("Approve"); `primary` is the blue one. */
export function MockChip({ primary, children }: { primary?: boolean; children: ReactNode }) {
  return <i className={cx("rounded-full px-2 text-label font-semibold not-italic", primary ? "bg-accent text-on-accent" : "bg-control text-fg")}>{children}</i>
}
