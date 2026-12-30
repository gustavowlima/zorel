// The limits of a plan as rings one inside the other, around the AI's logo: the longest window outside (the week), the
// shortest inside (the 5 hours). Each outline is what is left of its limit: whole and green at first, it empties towards the top and turns orange, then red. It only draws: whoever shows it
// says the numbers.
import { cx } from "@zorel/ui"
import { logoOf, publicUrl } from "../components/logo-tile"

export type Tone = "ok" | "warning" | "critical"

export interface Limit {
  id: string
  label: string
  /** What is left, 0 to 100. */
  left: number
  tone: Tone
  renews: string | null
}

const STEP = 14
/** The marks drawn in black: white here, since there is no light tile behind them. */
const BLACK = new Set(["codex", "lmstudio", "ollama", "opencode"])
const COLOR: Record<Tone, string> = { ok: "text-success", warning: "text-warning", critical: "text-danger" }
/** The colour of a ring and of its line. */
export const colorOf = (limit: Limit) => COLOR[limit.tone]

/** With no limits (none read yet) it is one empty outline. */
export function LimitRings({ provider, limits, className }: { provider: string; limits: readonly Limit[]; className?: string }) {
  const logo = logoOf("providers", [provider])
  // What two rings leave inside, so the logos match; a third ring takes its room from it.
  const size = 1.6 * (46 - Math.max(limits.length - 1, 1) * STEP - 5)
  return (
    <svg viewBox="0 0 100 100" className={cx("fill-none", className)} strokeWidth={8} strokeLinejoin="round" strokeLinecap="round" aria-hidden>
      {logo && <image href={publicUrl("brand/providers/" + logo + ".svg")} x={50 - size / 2} y={50 - size / 2} width={size} height={size} className={BLACK.has(logo) ? "brightness-0 invert" : undefined} />}
      {limits.length === 0 && <circle cx={50} cy={50} r={46} className="stroke-border-strong" />}
      {limits.map((limit, ring) => {
        const at = { cx: 50, cy: 50, r: 46 - ring * STEP, transform: "rotate(-90 50 50)" } // from the top, clockwise
        return (
          <g key={limit.id}>
            <circle {...at} className="stroke-border-strong" />
            {limit.left > 0 && (
              <circle
                {...at}
                pathLength={100}
                strokeDasharray={limit.left + " 100"}
                style={{ "--left": limit.left } as React.CSSProperties}
                className={cx("stroke-current transition-[stroke-dashoffset,stroke-dasharray] duration-700 ease-out motion-reduce:transition-none starting:[stroke-dashoffset:var(--left)]", colorOf(limit))}
              />
            )}
          </g>
        )
      })}
    </svg>
  )
}
