import type React from "react"
import { hueColor } from "./agent-face.tsx"

/** `caret`: a flag above a text caret; `cell`: a tab on a selected cell's corner; `pointer`: a pointer arrow with a name. */
export type PresenceShape = "caret" | "cell" | "pointer"

/** A participant's name flag in their hue. Positioned by the caller (it is `position: absolute` inside a relative parent). */
export function PresenceFlag({ name, color, shape = "caret", position = 0 }: { name: string; color?: string | null; shape?: PresenceShape; position?: number }) {
  return (
    <span className={`zr-flag zr-flag-${shape}`} data-shape={shape} style={{ "--hue": hueColor(color, position) } as React.CSSProperties}>
      {shape === "pointer" && (
        <svg className="zr-flag-arrow" width="14" height="18" viewBox="0 0 14 18" aria-hidden>
          <path d="M0 0L0 17L4.5 12.5L7.5 19.5L10.5 18L7.5 11.5L13.5 11.5Z" fill="var(--hue)" />
        </svg>
      )}
      <span className="zr-flag-name">{name}</span>
    </span>
  )
}
