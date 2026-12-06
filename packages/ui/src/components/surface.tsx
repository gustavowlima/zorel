import type { ComponentProps, HTMLAttributes, ReactNode } from "react"

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={`zr-card${className ? ` ${className}` : ""}`} />
}

/** A screen's content: fills the panel edge to edge with --page-pad at the sides, never a centred column (a column is for
 * reading, in chat and Home). Every page starts here so toolbars and content line up on all of them; a page's own class
 * only sets how its blocks are spaced. */
export function Page({ className, ...props }: ComponentProps<"section">) {
  return <section {...props} className={`zr-page${className ? ` ${className}` : ""}`} />
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" | "success" | "warning" | "danger" }) {
  return <span className={`zr-pill zr-pill-${tone}`}>{children}</span>
}

export function Spinner({ label }: { label: string }) {
  return <span role="status" aria-label={label} className="zr-spinner" />
}
