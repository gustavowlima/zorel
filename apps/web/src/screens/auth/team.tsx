import { useRef } from "react"
import { AgentFace, cx } from "@zorel/ui/auth"
import { BrandMark } from "../../shell/brand-mark"
import { useGaze } from "./gaze"

// The names every new Zorel starts with. Never the account's own agents: before signing in, the page shows nothing of it.
const TEAM = [["Bia", "rose"], ["Téo", "coral"], ["Rafa", "aqua"], ["Luna", "iris"], ["Lia", "orchid"]] as const

interface Mood {
  /** A password is being typed: eyes closed. */
  shut: boolean
  /** The sign-in worked: a hop on the way in. */
  arrived: boolean
  className?: string
}

/** Five agents above the form. */
export function Team({ shut, arrived, className }: Mood) {
  const box = useRef<HTMLDivElement>(null)
  useGaze(box)
  return (
    <div ref={box} className={cx("zr-team", className)} data-shut={shut || undefined} data-in={arrived || undefined} aria-hidden>
      {TEAM.map(([name, color], n) => (
        <span key={name} style={{ "--n": n } as React.CSSProperties}>
          <AgentFace name={name} color={color} size={48} />
        </span>
      ))}
    </div>
  )
}

/** The panel beside the form: the mark, large and awake. */
export function MarkPanel({ shut, arrived, className }: Mood) {
  const box = useRef<HTMLDivElement>(null)
  useGaze(box)
  return (
    <div ref={box} className={cx("zr-mark-panel", className)} data-shut={shut || undefined} data-in={arrived || undefined} aria-hidden>
      <span style={{ "--n": 0 } as React.CSSProperties}><BrandMark className="size-full" /></span>
    </div>
  )
}
