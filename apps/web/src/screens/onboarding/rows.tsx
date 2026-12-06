// The pieces the steps share: a card of rows, one row (a tile, the name and a small "Optional" pill, what it says under it,
// a control at the end) and the "Allowed / Connected / Ready" badge.
import { t } from "@zorel/i18n"
import { Check } from "lucide-react"
import type { ReactNode } from "react"

export function CardRows({ children }: { children: ReactNode }) {
  return <div className="zr-onb-card">{children}</div>
}

export function Row({ tile, title, optional, hint, control }: { tile: ReactNode; title: string; optional?: boolean; hint?: string; control?: ReactNode }) {
  return (
    <div className="zr-onb-row">
      {tile}
      <div className="zr-onb-row-text">
        <div className="zr-onb-row-title">
          {title}
          {optional && <span className="zr-onb-optional">{t("firstRun.permOptional")}</span>}
        </div>
        {hint && <div className="zr-onb-small zr-onb-muted">{hint}</div>}
      </div>
      {control}
    </div>
  )
}

/** A tile with the provider's initial (the brand marks are not part of this build). `light` is a white tile with a black letter. */
export function Tile({ children, color, light = false }: { children: ReactNode; color?: string; light?: boolean }) {
  return <span className={light ? "zr-onb-tile zr-onb-tile-light" : "zr-onb-tile"} style={color ? { background: color } : undefined} aria-hidden>{children}</span>
}

export function OkBadge({ label }: { label: string }) {
  return (
    <span className="zr-onb-ok">
      <span className="zr-onb-ok-disc" aria-hidden><Check size={11} /></span>
      {label}
    </span>
  )
}
