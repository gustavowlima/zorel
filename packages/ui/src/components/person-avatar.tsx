import type React from "react"
import { AgentFace, hueColor } from "./agent-face.tsx"

/** Up to two initials of a name. */
export const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase() ?? "")
    .join("")

/** A person: a circle of their hue with initials. `label` names it for assistive tech; omit when a name sits beside. */
export function PersonAvatar({ name, color, position = 0, size = 28, label }: { name: string; color?: string | null; position?: number; size?: number; label?: string }) {
  return (
    <span
      className="zr-person"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), "--hue": hueColor(color, position) } as React.CSSProperties}
    >
      {initialsOf(name)}
    </span>
  )
}

export type Participant = { kind: "agent" | "person"; name: string; color?: string | null; working?: boolean }

/** Agents and people side by side, overlapping; past `max` the rest collapse into a "+N" bubble. */
export function AvatarStack({ people, max = 4, size = 28, label }: { people: readonly Participant[]; max?: number; size?: number; label: string }) {
  const shown = people.slice(0, max)
  const rest = people.length - shown.length
  return (
    <span className="zr-stack" role="group" aria-label={label}>
      {shown.map((p, i) => (
        <span key={`${p.kind}-${p.name}-${i}`} className="zr-stack-item" title={p.name}>
          {p.kind === "agent" ? <AgentFace name={p.name} color={p.color} position={i} size={size} working={p.working} label={p.name} /> : <PersonAvatar name={p.name} color={p.color} position={i} size={size} label={p.name} />}
        </span>
      ))}
      {rest > 0 && (
        <span className="zr-stack-item zr-stack-more" style={{ width: size, height: size }} aria-label={`+${rest}`}>
          +{rest}
        </span>
      )}
    </span>
  )
}
