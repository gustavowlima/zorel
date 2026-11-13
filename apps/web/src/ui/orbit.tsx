// The new chat's backdrop, after Zorel's mark (orchestration): barely-there concentric orbits (the border's faintest
// tone, quieter still under the text in the middle), two spokes coming in from
// opposite corners and ending in dots like the logo's arcs, and a few agents (accent dots) slowly circling. Pure SVG
// and CSS, fading out toward the edges; decoration only (aria-hidden, no pointer events); the agents stand still
// under reduced motion.
import { cn } from "@/lib/utils"

// The drawing both backdrops share (this one and the first run's, onboarding.tsx), in a 1200-unit square.
export const RINGS = [110, 200, 300, 410, 530] as const
// The agents: their tone (--z-agent-N), orbit, where on it they start (degrees), size, and how long one turn takes
// (seconds). The new chat's backdrop shows the first four, a step smaller.
export const ORBITERS = [
  { tone: 1, r: 200, at: 215, size: 6, turn: 140 },
  { tone: 3, r: 300, at: 40, size: 5, turn: 200 },
  { tone: 2, r: 410, at: 160, size: 4.5, turn: 260 },
  { tone: 4, r: 300, at: 290, size: 4.5, turn: 200 },
  { tone: 5, r: 530, at: 100, size: 3.5, turn: 320 },
  { tone: 6, r: 410, at: 330, size: 3.5, turn: 260 }
] as const
// The two spokes, as the mark's arcs meet its core from opposite corners.
export const Spokes = () => (
  <>
    <line x1="-430" y1="-430" x2="-90" y2="-90" />
    <line x1="430" y1="430" x2="90" y2="90" />
  </>
)

export function OrbitBackdrop({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("pointer-events-none overflow-hidden [mask-image:radial-gradient(ellipse_60%_55%_at_50%_45%,rgba(0,0,0,0.25)_0%,black_35%,transparent_72%)]", className)}>
      <svg viewBox="-600 -600 1200 1200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="size-full">
        {RINGS.map((r) => (
          <circle key={r} r={r} fill="none" stroke="var(--z-border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        <g stroke="var(--z-border)" strokeWidth="1" vectorEffect="non-scaling-stroke">
          <Spokes />
        </g>
        <circle cx="-300" cy="-300" r="4" fill="var(--z-accent)" opacity="0.35" />
        <circle cx="300" cy="300" r="4" fill="var(--z-accent)" opacity="0.35" />
        {ORBITERS.slice(0, 4).map((a) => (
          <g key={a.tone} className="origin-center animate-spin motion-reduce:animate-none" style={{ animationDuration: `${a.turn}s`, rotate: `${a.at}deg` }}>
            <circle cx={a.r} cy="0" r={a.size - 1} fill="var(--z-accent)" opacity="0.3" />
          </g>
        ))}
      </svg>
    </div>
  )
}
