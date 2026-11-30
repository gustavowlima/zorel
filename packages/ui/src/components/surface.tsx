import type { HTMLAttributes, ReactNode } from "react"

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={`zr-card${className ? ` ${className}` : ""}`} />
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" | "success" | "warning" | "danger" }) {
  return <span className={`zr-pill zr-pill-${tone}`}>{children}</span>
}

export function Spinner({ label }: { label: string }) {
  return <span role="status" aria-label={label} className="zr-spinner" />
}
