/** The named hues, in the palette's order (zorel-model `hue::KEYS`; the contract's AGENT_HUES). */
export const HUES = ["lavender", "aqua", "rose", "lime", "orchid", "coral", "sky", "iris", "gold", "sage", "sand", "slate"] as const

/** The CSS colour of an agent's `color`: a named hue's token, a `#rrggbb` of its own, or the position's hue when none. */
export function hueColor(color: string | null | undefined, position = 0): string {
  if (color && color.startsWith("#")) return color
  const index = color ? HUES.indexOf(color as (typeof HUES)[number]) : -1
  return `var(--color-agent-${(index >= 0 ? index : position % 6) + 1})`
}

/** An agent: a round face in its hue with two eyes. `label` names it for assistive tech; omit it when a name sits beside. */
export function AgentFace({ color, position, size = 28, label }: { color?: string | null; position?: number; size?: number; label?: string }) {
  return (
    <span
      className="zr-face"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ width: size, height: size, background: hueColor(color, position) }}
    >
      <i /><i />
    </span>
  )
}
