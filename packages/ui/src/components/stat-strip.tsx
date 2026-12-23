import type { ReactNode } from "react"
import { cx } from "../cx"

export interface StatStripProps {
  /** Names the group for a screen reader. */
  label: string
  items: Array<{ label: string; value: ReactNode }>
  className?: string
}

/** A row of figures, each over its name, on one card with a hairline between them (a profile's totals, a run's numbers). */
export function StatStrip({ label, items, className }: StatStripProps) {
  return (
    <dl
      aria-label={label}
      // The hairlines are the card's colour showing through a 1px gap, so they stay right when the row wraps to two columns.
      className={cx("zr-stat-strip m-0 grid grid-flow-col auto-cols-fr gap-px overflow-hidden rounded-block border border-border bg-border max-[640px]:grid-flow-row max-[640px]:grid-cols-2 max-[640px]:[&>:last-child:nth-child(odd)]:col-span-2", className)}
    >
      {items.map((item) => (
        <div key={item.label} className="zr-stat flex min-w-0 flex-col-reverse items-center justify-center gap-1 bg-surface px-3 py-4 text-center">
          <dt className="text-small leading-small text-fg-muted">{item.label}</dt>
          <dd className="m-0 text-title leading-title font-semibold tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}
