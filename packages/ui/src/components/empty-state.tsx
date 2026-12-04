import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

/** An empty page or block: a restrained illustration (the moment's icon on neutral rings, one accent line), what is missing, and the way out. */
export function EmptyState({ icon: Icon, title, hint, action }: { icon: LucideIcon; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="zr-empty">
      <span className="zr-empty-art" aria-hidden>
        <span className="zr-empty-ring" />
        <span className="zr-empty-tile"><Icon size={22} strokeWidth={1.6} /></span>
        <i className="zr-empty-dot" />
      </span>
      <h3 className="zr-empty-title">{title}</h3>
      {hint && <p className="zr-empty-hint">{hint}</p>}
      {action}
    </div>
  )
}
