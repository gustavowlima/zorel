import { type PointerEvent, useRef } from "react"
import { cx } from "@zorel/ui"
import { type Cell, HEIGHT, hexPoints, LATTICE_CELLS, nearby, SCATTER, tint, TILE_H, TILE_PATH, type Tone, W, WIDTH, Z_CELLS } from "./hive-rules"
import "./auth.css"

const FILL: Record<Tone, string> = {
  top: "var(--color-accent-text)",
  mid: "var(--color-text)",
  bottom: "var(--color-accent)",
  accent: "var(--color-accent-soft)",
  ghost: "var(--color-bg-surface)"
}

const CLEAR = "rgba(10,132,255,0)"

const LATTICE = { width: W, height: TILE_H, patternUnits: "userSpaceOnUse" } as const
const FRAME = { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, preserveAspectRatio: "xMidYMid slice" } as const

function Lit({ cell, index }: { cell: Cell; index?: number }) {
  const lit = index !== undefined
  const fill = FILL[cell.tone]
  return (
    <polygon
      points={hexPoints(cell.x, cell.y)}
      fill={fill}
      stroke={lit ? fill : "none"}
      strokeWidth={1.8}
      strokeLinejoin="round"
      className={lit ? "auth-cell" : undefined}
      style={lit ? { "--i": index } as React.CSSProperties : undefined}
    />
  )
}

/**
 * The backdrop of the sign-in screens: the logo's honeycomb with the Z lit. The cells near the pointer light up in the
 * accent, each by its own distance (brightest under the pointer, fading outward) and ease back out when it leaves.
 */
export function Hive({ className }: { className?: string }) {
  const frame = useRef<SVGSVGElement>(null)
  const cells = useRef<Array<SVGPolygonElement | null>>([])
  const lit = useRef<number[]>([])

  const set = (indices: number[], level: (i: number) => string) => {
    for (const i of indices) cells.current[i]?.setAttribute("fill", level(i))
  }
  const follow = (e: PointerEvent<HTMLDivElement>) => {
    const ctm = frame.current?.getScreenCTM()
    if (!ctm || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
    const next = nearby(at.x, at.y)
    const now = new Set(next)
    set(lit.current.filter((i) => !now.has(i)), () => CLEAR)
    set(next, (i) => tint(Math.hypot((LATTICE_CELLS[i]?.x ?? 0) - at.x, (LATTICE_CELLS[i]?.y ?? 0) - at.y)))
    lit.current = next
  }
  const leave = () => {
    set(lit.current, () => CLEAR)
    lit.current = []
  }

  return (
    <div onPointerMove={follow} onPointerLeave={leave} className={cx("relative overflow-hidden", className)} aria-hidden>
      <svg ref={frame} className="absolute inset-0 size-full" aria-hidden {...FRAME}>
        <pattern id="auth-lattice" {...LATTICE}>
          <path d={TILE_PATH} fill="none" style={{ stroke: "var(--color-border)" }} strokeWidth={1} />
        </pattern>
        <rect width={WIDTH} height={HEIGHT} fill="url(#auth-lattice)" />
        {LATTICE_CELLS.map((c, i) => (
          <polygon key={`${c.x}-${c.y}`} ref={(el) => { cells.current[i] = el }} points={hexPoints(c.x, c.y)} className="auth-glow" fill={CLEAR} />
        ))}
        {SCATTER.map((c) => <Lit key={`${c.x}-${c.y}`} cell={c} />)}
        {Z_CELLS.map((c, i) => <Lit key={`${c.x}-${c.y}`} cell={c} index={i} />)}
      </svg>
    </div>
  )
}
