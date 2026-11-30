// OrbitBackdrop (design 6jBcQxoWmE): a soft blue glow and slow rings behind the first run, one more ring per step,
// four of them carrying an agent-coloured dot. Decoration only.
import type { Step } from "./rules"

/** How many rings each step shows: the team "grows" as the steps go by. */
const RINGS: Record<Step | "ready", number> = { hello: 1, scan: 2, ask: 3, trust: 4, perms: 5, suggest: 6, ready: 6 }
const DOTS: Record<number, string> = { 3: "var(--color-agent-2)", 4: "var(--color-agent-3)", 5: "var(--color-agent-1)", 6: "var(--color-agent-4)" }

export function OrbitBackdrop({ step }: { step: Step | "ready" }) {
  const shown = RINGS[step]
  return (
    <div className="zr-orb" aria-hidden>
      <span className="zr-orb-glow" />
      {[1, 2, 3, 4, 5, 6].map((n) => (
        <span key={n} className={`zr-orb-ring zr-orb-r${n}`} data-hidden={n > shown || undefined}>
          {DOTS[n] && <i style={{ background: DOTS[n] }} />}
        </span>
      ))}
    </div>
  )
}
