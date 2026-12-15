// A page that is still loading draws the shape of what is coming, softly pulsing, instead of a spinner: no layout jump
// when the data lands. `rows` stacked blocks of varying width; one status for screen readers.
import type { CSSProperties } from "react"
import { cx } from "../cx.ts"

const ROW = {
  row: "h-14",
  line: "h-3.5 rounded-full"
} as const

const WIDTHS = ["100%", "88%", "94%", "76%", "100%", "82%"]

export function Skeleton({ rows = 3, row = "row", label, className }: { rows?: number; row?: "row" | "line"; label: string; className?: string }) {
  return (
    <div className={cx("zr-skel-list flex w-full flex-col gap-2", className)} role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholder blocks with no data; only their count is meaningful
        <span key={i} className={cx("zr-skel relative block w-(--w) overflow-hidden rounded-card bg-surface", "after:absolute after:inset-0 after:animate-sweep after:bg-linear-to-r after:from-transparent after:via-shimmer after:to-transparent after:content-[''] after:[transform:translateX(-100%)] motion-reduce:after:animate-none motion-off:after:hidden", ROW[row])} style={{ "--w": WIDTHS[i % WIDTHS.length] } as CSSProperties} />
      ))}
    </div>
  )
}
