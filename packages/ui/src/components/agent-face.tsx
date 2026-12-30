import type React from "react"
import { cx } from "../cx"
import { EYES, eyesOf, faceBox } from "../face"

/** The named hues, in the palette's order (zorel-model `hue::KEYS`; the contract's AGENT_HUES). */
export const HUES = ["lavender", "aqua", "rose", "lime", "orchid", "coral", "sky", "iris", "gold", "sage", "sand", "slate"] as const

/** The CSS colour of an agent's `color`: a named hue's token, a `#rrggbb` of its own, or the position's hue when none. */
export function hueColor(color: string | null | undefined, position = 0): string {
  if (color && (color.startsWith("#") || color.startsWith("var("))) return color
  const index = color ? HUES.indexOf(color as (typeof HUES)[number]) : -1
  return `var(--color-agent-${(index >= 0 ? index : position % 6) + 1})`
}

/** The points of a pointy-top hexagon of radius `r` in a 100 by 100 box, from the top clockwise. */
export const hexagon = (r: number) =>
  Array.from({ length: 6 }, (_, j) => {
    const turn = ((60 * j - 90) * Math.PI) / 180
    return `${(50 + Math.cos(turn) * r).toFixed(1)},${(50 + Math.sin(turn) * r).toFixed(1)}`
  }).join(" ")

/** An agent: a rounded square tinted with its hue, and two eyes whose shape comes from its name (face.ts). Idle is still;
 * `working` blinks and looks aside. `label` names it for assistive tech; omit it when a name sits beside. */
export function AgentFace({ name, color, position = 0, size = 28, label, working = false, className }: { className?: string; name?: string | null | undefined; color?: string | null | undefined; position?: number; size?: number; label?: string; working?: boolean }) {
  const shape = eyesOf(name?.trim() || `agent ${position}`)
  const eyes = EYES[shape]
  return (
    <span
      className={cx("zr-face", working && "zr-face-working", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-eyes={shape}
      style={{ width: size, height: size, "--hue": hueColor(color, position) } as React.CSSProperties}
    >
      <svg viewBox={faceBox(size)} width={size} height={size} aria-hidden>
        <g className="zr-face-eyes">
          {"path" in eyes ? <path d={eyes.path} fill="none" strokeWidth={eyes.stroke} strokeLinecap="round" /> : eyes.rects.map((eye) => <rect key={eye.x} {...eye} />)}
        </g>
      </svg>
    </span>
  )
}
