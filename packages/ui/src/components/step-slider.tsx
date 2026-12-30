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

/** Thin bars that grow to the right, cut to a wedge. */
const BARS = "absolute inset-0 bg-[repeating-linear-gradient(90deg,currentColor_0_2px,transparent_2px_6px)] [clip-path:polygon(0_84%,100%_0,100%_100%,0_100%)]"

/**
 * A level, low to high: bars that grow, filled up to the "now" line, which snaps to one stop per option; the picked name at the right.
 * A real `<input type="range">` (arrows, Home/End, drag, click on the track and the platform's screen reader support) laid
 * invisibly over the drawing, so the line can ease instead of jumping.
 */
export function StepSlider({ label, options, value, onChange, className }: StepSliderProps) {
  const last = options.length - 1
  const index = Math.max(0, options.findIndex((o) => o.id === value))
  const current = options[index]?.label ?? ""
  return (
    <div className={cx("zr-step flex min-w-0 flex-1 items-center gap-3", className)}>
      <div className="zr-step-control group/step relative h-(--control-h) min-w-0 flex-1 [--thumb:calc(var(--spacing)*5)]" style={{ "--i": index, "--last": last, "--at": `${(index / last) * 100}%` } as React.CSSProperties}>
        <input
          type="range"
          className="zr-step-input absolute inset-0 m-0 size-full cursor-default appearance-none bg-transparent opacity-0 outline-none [&::-moz-range-thumb]:size-(--thumb) [&::-moz-range-thumb]:border-0 [&::-moz-range-track]:h-9 [&::-moz-range-track]:bg-transparent [&::-webkit-slider-runnable-track]:h-9 [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:mt-2 [&::-webkit-slider-thumb]:size-(--thumb) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:border-0"
          min={0}
          max={last}
          step={1}
          value={index}
          aria-label={label}
          aria-valuetext={current}
          onChange={(event) => {
            const next = options[Number(event.target.value)]
            if (next && next.id !== value) onChange(next.id)
          }}
        />
        <span className="zr-step-track pointer-events-none absolute inset-y-1 right-[calc(var(--thumb)/2)] left-[calc(var(--thumb)/2)] text-control-active" aria-hidden>
          <span className={cx("zr-step-bars", BARS)} />
          <span className={cx("zr-step-fill text-accent transition-[clip-path] duration-(--dur) ease-out motion-reduce:transition-none", BARS, "[clip-path:polygon(0_84%,var(--at)_calc(84%-var(--i)/var(--last)*84%),var(--at)_100%,0_100%)]")} />
          <span className="zr-step-now absolute -inset-y-0.5 left-(--at) -ml-0.5 w-1 rounded-full bg-now transition-[left,scale] duration-(--dur) ease-out group-has-[:active]/step:scale-x-150 group-has-[:focus-visible]/step:scale-x-150 motion-reduce:transition-none" />
        </span>
      </div>
      <span className="zr-step-value w-13 flex-none text-right text-small whitespace-nowrap text-fg" aria-hidden>{current}</span>
    </div>
  )
}
