// A draggable edge that is also a keyboard splitter: pointer drag or the arrow keys change a width within its limits,
// the value is read by assistive technology (the side panel's left edge and the file tree's right edge).
import { useRef } from "react"

interface SplitterProps {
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
}

export function Splitter({ label, value, min, max, edge, step = 32, onChange, onCommit }: SplitterProps) {
  const start = useRef<{ x: number; width: number } | null>(null)
  const clamp = (width: number) => Math.min(Math.max(width, min), Math.max(max, min))
  // The panel's left edge grows the box when dragged left; the tree's right edge when dragged right.
  const sign = edge === "left" ? -1 : 1
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      className={`pn-splitter pn-splitter-${edge}`}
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
