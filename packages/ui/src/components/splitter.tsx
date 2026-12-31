// A draggable edge that is also a keyboard splitter: pointer drag or the arrow keys change a width within its limits,
// the value is read by assistive technology (a side panel's left edge, a file tree's right edge).
import { useRef } from "react"
import { cx } from "../cx"

export interface SplitterProps {
  label: string
  value: number
  min: number
  max: number
  /** Which edge of its box it sits on: dragging toward the box's inside makes it narrower. */
  edge: "left" | "right"
  step?: number
  onChange: (value: number) => void
  /** The drag or key press ended: keep the value. */
  onCommit?: (value: number) => void
  className?: string
}

// A thread of light that grows from the middle and fades out at both ends; brighter while it is dragged.
const LINE = "after:absolute after:inset-y-0 after:left-0.75 after:w-0.5 after:scale-y-50 after:rounded-full after:bg-[linear-gradient(to_bottom,transparent,var(--color-text-muted)_30%,var(--color-text-muted)_70%,transparent)] after:opacity-0 after:transition-[opacity,scale] after:duration-(--dur) after:ease-out after:content-[''] hover:after:scale-y-100 hover:after:opacity-60 hover:after:delay-75 focus-visible:after:scale-y-100 focus-visible:after:opacity-60 active:after:scale-y-100 active:after:opacity-100 motion-reduce:after:transition-none"

const EDGE_SIDE = { left: "-left-1", right: "-right-1" } as const

export function Splitter({ label, value, min, max, edge, step = 32, onChange, onCommit, className }: SplitterProps) {
  const start = useRef<{ x: number; width: number } | null>(null)
  const clamp = (width: number) => Math.min(Math.max(width, min), Math.max(max, min))
  // The panel's left edge grows the box when dragged left; the tree's right edge when dragged right.
  const sign = edge === "left" ? -1 : 1
  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable, keyboard-operable window splitter is the separator role's interactive form; an hr is not focusable or valued
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      className={cx("zr-splitter phone:hidden absolute inset-y-0 z-5 w-2 cursor-col-resize touch-none outline-none ", LINE, EDGE_SIDE[edge], className)}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX, width: value }
      }}
      onPointerMove={(event) => start.current && onChange(clamp(start.current.width + sign * (event.clientX - start.current.x)))}
      onPointerUp={(event) => {
        if (!start.current) return
        const width = clamp(start.current.width + sign * (event.clientX - start.current.x))
        start.current = null
        onChange(width)
        onCommit?.(width)
      }}
      onKeyDown={(event) => {
        const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0
        if (delta === 0) return
        event.preventDefault()
        event.stopPropagation()
        const width = clamp(value + sign * delta * step)
        onChange(width)
        onCommit?.(width)
      }}
    />
  )
}
