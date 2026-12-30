import type { ReactNode } from "react"
import type { ZIcon } from "@zorel/icons"
import { cx } from "../cx"

export interface Stat {
  label: string
  value: ReactNode
  icon?: ZIcon | undefined
  /** How much it moved since the period before ("+12%"), beside the figure. */
  delta?: ReactNode
  /** A few quiet words under the figure. */
  note?: ReactNode
}

export interface StatStripProps {
  /** Names the group for a screen reader. */
  label: string
  items: Stat[]
  className?: string
}

/** A row of figures, each under its name, on one card with a hairline between them (a page's totals, a run's numbers). Up to four read big. */
export function StatStrip({ label, items, className }: StatStripProps) {
  const many = items.length > 4
  return (
    <dl
      aria-label={label}
      // The hairlines are the card's colour showing through a 1px gap, so they stay right when the row wraps to two columns.
      className={cx("zr-stat-strip m-0 grid flex-none grid-flow-col auto-cols-fr gap-px overflow-hidden rounded-block border border-border bg-border max-[640px]:grid-flow-row max-[640px]:grid-cols-2 max-[640px]:[&>:last-child:nth-child(odd)]:col-span-2", className)}
    >
      {items.map(({ label: name, value, icon: Glyph, delta, note }) => (
        <div key={name} className={cx("zr-stat flex min-w-0 flex-col gap-1 bg-surface py-4 phone:px-4", many ? "px-4" : "px-5")}>
          <dt className="flex items-start justify-between gap-2 text-small leading-small text-fg-muted">{name}{Glyph && <Glyph size={16} aria-hidden className="flex-none text-fg-dim" />}</dt>
          <dd className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className={cx("min-w-0 font-semibold tracking-[-0.02em] wrap-anywhere", many ? "text-title leading-title" : "text-metric leading-metric")}>{value}</span>
            {delta && <span className="text-small leading-small text-fg-secondary tabular-nums">{delta}</span>}
          </dd>
          {note && <dd className="m-0 text-small leading-small text-fg-muted">{note}</dd>}
        </div>
      ))}
    </dl>
  )
}
