// OrbitBackdrop (design 6jBcQxoWmE): a soft blue glow and slow rings behind the first run, one more ring per step,
// four of them carrying an agent-coloured dot. Decoration only.
import type { Step } from "./rules"
import { cx } from "@zorel/ui"

/** How many rings each step shows: the team "grows" as the steps go by. */
const RINGS: Record<Step | "ready", number> = { hello: 1, scan: 2, ask: 3, trust: 4, perms: 5, suggest: 6, ready: 6 }

/** Each ring: its size (centred on the hero by a negative margin of half of it), how slowly it turns and which way, and its dot (a place on the ring and an agent colour). */
const RING_SPECS = [
  { size: "size-60 -mt-30 -ml-30", turn: "90s" },
  { size: "size-100 -mt-50 -ml-50", turn: "110s" },
  { size: "size-140 -mt-70 -ml-70", turn: "130s", reverse: true, dot: { left: "2%", top: "40%", color: "var(--color-agent-2)" } },
  { size: "size-220 -mt-110 -ml-110", turn: "150s", dot: { left: "95%", top: "28%", color: "var(--color-agent-3)" } },
  { size: "size-290 -mt-145 -ml-145", turn: "170s", reverse: true, dot: { left: "6%", top: "22%", color: "var(--color-agent-1)" } },
  { size: "size-360 -mt-180 -ml-180", turn: "190s", dot: { left: "92%", top: "70%", color: "var(--color-agent-4)" } }
] as const

export function OrbitBackdrop({ step }: { step: Step | "ready" }) {
  const shown = RINGS[step]
  return (
    <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden>
      <span className="absolute top-44 left-1/2 -mt-112.5 -ml-112.5 size-225 rounded-full bg-radial from-accent/10 via-accent/3 via-35% to-transparent to-65%" />
      {RING_SPECS.map((ring, n) => (
        <span
          key={ring.size}
          className={cx("zr-onb-turn absolute top-44 left-1/2 rounded-full border border-fg/6 transition-opacity duration-400 data-[hidden]:opacity-0", ring.size)}
          style={{ animationDuration: ring.turn, animationDirection: "reverse" in ring ? "reverse" : undefined }}
          data-hidden={n >= shown || undefined}
        >
          {"dot" in ring && <i className="absolute -mt-1 -ml-1 size-2 rounded-full opacity-70" style={{ left: ring.dot.left, top: ring.dot.top, background: ring.dot.color }} />}
        </span>
      ))}
    </div>
  )
}
