// A page that is still loading draws the shape of what is coming, softly pulsing, instead of a spinner: no layout jump
// when the data lands. `rows` stacked blocks of varying width; one status for screen readers.
import type { CSSProperties } from "react"

const WIDTHS = ["100%", "88%", "94%", "76%", "100%", "82%"]

export function Skeleton({ rows = 3, row = "row", label, className }: { rows?: number; row?: "row" | "line"; label: string; className?: string }) {
  return (
    <div className={`zr-skel-list${className ? ` ${className}` : ""}`} role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className={`zr-skel zr-skel-${row}`} style={{ "--w": WIDTHS[i % WIDTHS.length] } as CSSProperties} />
      ))}
    </div>
  )
}
