import type { CSSProperties } from "react"
import { cx } from "../cx"

export interface StepSliderProps {
  /** The accessible name of the slider. */
  label: string
  /** The stops in order; the first is the leftmost. */
  options: Array<{ id: string; label: string }>
  value: string
  onChange: (id: string) => void
  className?: string
}

/** Half the knob: the first and the last stop sit that far from the ends. */
const RAIL = "absolute inset-x-2.5"

/**
 * A level, low to high: a thin rail with a round knob that snaps to one stop per option, and every option's name under its stop.
 * A real `<input type="range">` (arrows, Home/End, drag, a click on the rail or on a name, the platform's screen reader support)
 * laid invisibly over the drawing, so the knob can ease instead of jumping.
 */
export function StepSlider({ label, options, value, onChange, className }: StepSliderProps) {
  const last = options.length - 1
  const index = Math.max(0, options.findIndex((o) => o.id === value))
  return (
    <div className={cx("zr-step group/step relative h-12 w-full min-w-0", className)} style={{ "--at": `${(index / last) * 100}%` } as CSSProperties}>
      <input
        type="range"
        className="absolute inset-0 z-1 m-0 size-full cursor-default appearance-none bg-transparent opacity-0 outline-none [&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:border-0 [&::-moz-range-track]:h-12 [&::-webkit-slider-runnable-track]:h-12 [&::-webkit-slider-thumb]:h-12 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none"
        min={0}
        max={last}
        step={1}
        value={index}
        aria-label={label}
        aria-valuetext={options[index]?.label ?? ""}
        onChange={(event) => {
          const next = options[Number(event.target.value)]
          if (next && next.id !== value) onChange(next.id)
        }}
      />
      <span aria-hidden className="absolute inset-x-0 top-2 h-1.5 overflow-hidden rounded-full bg-control-active">
        <span className={cx(RAIL, "inset-y-0")}>
          <span className="absolute inset-y-0 -left-2.5 w-[calc(var(--at)+var(--spacing)*2.5)] bg-primary transition-[width] duration-(--dur) ease-out motion-reduce:transition-none" />
          {options.map((o, i) => (
            <span key={o.id} className={cx("absolute top-1/2 -mt-0.5 -ml-0.5 size-1 rounded-full", i < index ? "bg-on-primary/45" : "bg-fg-dim")} style={{ left: `${(i / last) * 100}%` }} />
          ))}
        </span>
      </span>
      <span aria-hidden className={cx(RAIL, "top-2.75")}>
        <span className="absolute -mt-2.5 -ml-2.5 size-5 rounded-full bg-primary shadow-knob transition-[left,scale] duration-(--dur) ease-out left-(--at) group-hover/step:scale-110 group-has-[:active]/step:scale-120 group-has-[:focus-visible]/step:scale-120 motion-reduce:transition-none" />
      </span>
      <span aria-hidden className={cx(RAIL, "bottom-0 h-4.5 text-small")}>
        {options.map((o, i) => (
          <span
            key={o.id}
            className={cx("absolute bottom-0 whitespace-nowrap transition-colors duration-(--dur)", i === 0 ? "-left-2.5" : i === last ? "-right-2.5" : "-translate-x-1/2", i === index ? "font-medium text-fg" : "text-fg-muted")}
            style={i > 0 && i < last ? { left: `${(i / last) * 100}%` } : undefined}
          >
            {o.label}
          </span>
        ))}
      </span>
    </div>
  )
}
