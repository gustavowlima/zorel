import type React from "react"
import { hueColor } from "./agent-face.tsx"
import { cx } from "../cx.ts"

/** `caret`: a flag above a text caret; `cell`: a tab on a selected cell's corner; `pointer`: a pointer arrow with a name. */
export type PresenceShape = "caret" | "cell" | "pointer"

// Per shape: where the flag sits and which corners are round (the one a caret or cell hangs from is square).
const SHAPE: Record<PresenceShape, { place: string; name: string }> = {
  caret: { place: "zr-flag-caret bottom-full -left-px", name: "rounded-tag rounded-bl-none" },
  cell: { place: "zr-flag-cell right-0 bottom-full", name: "rounded-tag rounded-b-none" },
  pointer: { place: "zr-flag-pointer transition-transform duration-(--dur) ease-out motion-reduce:transition-none", name: "mt-3 rounded-item rounded-tl-tag" }
}

/** A participant's name flag in their hue. Positioned by the caller (it is `position: absolute` inside a relative parent). */
export function PresenceFlag({ name, color, shape = "caret", position = 0, className }: { name: string; color?: string | null; shape?: PresenceShape; position?: number; className?: string }) {
  return (
    <span className={cx("zr-flag pointer-events-none absolute z-3 inline-flex items-start gap-0.5", SHAPE[shape].place, className)} data-shape={shape} style={{ "--hue": hueColor(color, position) } as React.CSSProperties}>
      {shape === "pointer" && (
        <svg className="zr-flag-arrow" width="14" height="18" viewBox="0 0 14 18" aria-hidden>
          <path d="M0 0L0 17L4.5 12.5L7.5 19.5L10.5 18L7.5 11.5L13.5 11.5Z" fill="var(--hue)" />
        </svg>
      )}
      <span className={cx("zr-flag-name bg-(color:--hue) px-1.5 py-px text-label leading-label font-medium whitespace-nowrap text-canvas", SHAPE[shape].name)}>{name}</span>
    </span>
  )
}
