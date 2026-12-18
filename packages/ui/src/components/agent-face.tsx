import type React from "react"
import { geometry, ringsOf, vertex } from "@zorel/contracts"
import { cx } from "../cx"

/** The named hues, in the palette's order (zorel-model `hue::KEYS`; the contract's AGENT_HUES). */
export const HUES = ["lavender", "aqua", "rose", "lime", "orchid", "coral", "sky", "iris", "gold", "sage", "sand", "slate"] as const

/** The CSS colour of an agent's `color`: a named hue's token, a `#rrggbb` of its own, or the position's hue when none. */
export function hueColor(color: string | null | undefined, position = 0): string {
  if (color && (color.startsWith("#") || color.startsWith("var("))) return color
  const index = color ? HUES.indexOf(color as (typeof HUES)[number]) : -1
  return `var(--color-agent-${(index >= 0 ? index : position % 6) + 1})`
}

/** The points of a pointy-top hexagon of radius `r` in a 100 by 100 box, from the top clockwise. */
export const hexagon = (r: number) => Array.from({ length: 6 }, (_, j) => vertex(j, r).map((x) => x.toFixed(1)).join(",")).join(" ")

/** An agent: three open hexagon rings in a hexagon of its hue. The name decides which edges are open and how the rings are
 * coloured (the same name always draws the same), so an agent reads as itself across the app. Idle is still; `working` draws the
 * lines again, outer ring first. `label` names it for assistive tech; omit it when a name sits beside. */
export function AgentFace({ name, color, position = 0, size = 28, label, working = false, className }: { className?: string; name?: string | null | undefined; color?: string | null | undefined; position?: number; size?: number; label?: string; working?: boolean }) {
  const { radii, width, back, corner } = geometry(size)
  const rings = ringsOf(name?.trim() || `agent ${position}`)
  return (
    <span
      className={cx("zr-face", working && "zr-face-working", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      style={{ width: size, height: size, "--hue": hueColor(color, position) } as React.CSSProperties}
    >
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden>
        <polygon className="zr-face-back" points={hexagon(back)} strokeWidth={corner * 2} strokeLinejoin="round" />
        {radii.map((r, k) =>
          (rings[k]?.edges ?? []).map((on, j) => {
            // Every edge is always drawn: a closed one retracts (CSS) instead of vanishing, so a new name morphs the shape.
            const [x1, y1] = vertex(j, r)
            const [x2, y2] = vertex((j + 1) % 6, r)
            return (
              <line
                // biome-ignore lint/suspicious/noArrayIndexKey: the rings and their edges are a fixed geometry that never reorders
                key={`${k}-${j}`}
                className={cx("zr-face-edge", "zr-face-t" + (rings[k]?.tone ?? 0))}
                data-off={on ? undefined : ""}
                pathLength={1}
                x1={x1.toFixed(1)} y1={y1.toFixed(1)} x2={x2.toFixed(1)} y2={y2.toFixed(1)}
                strokeWidth={width}
                strokeLinecap="round"
                style={{ "--o": (k * 0.35 + j * 0.07).toFixed(2) } as React.CSSProperties}
              />
            )
          })
        )}
      </svg>
    </span>
  )
}
