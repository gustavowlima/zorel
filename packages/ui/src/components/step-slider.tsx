import { cx } from "../cx.ts"

export interface StepSliderProps {
  /** The accessible name of the slider. */
  label: string
  /** The stops in order; the first is the leftmost. */
  options: Array<{ id: string; label: string }>
  value: string
  onChange: (id: string) => void
  className?: string
}

/**
 * A discrete slider: a thumb that snaps to one stop per option, the track filled up to it, the picked name at the right.
 * A real `<input type="range">` (arrows, Home/End, drag, click on the track and the platform's screen reader support) laid
 * invisibly over a drawn track, so the thumb can ease with a transform instead of jumping.
 */
export function StepSlider({ label, options, value, onChange, className }: StepSliderProps) {
  const last = options.length - 1
  const index = Math.max(0, options.findIndex((o) => o.id === value))
  const current = options[index]?.label ?? ""
  return (
    <div className={cx("zr-step flex min-w-0 flex-1 items-center gap-3", className)}>
      <div className="zr-step-control group/step relative h-(--control-h) min-w-0 flex-1 [--thumb:calc(var(--spacing)*5)]" style={{ "--i": index, "--last": last } as React.CSSProperties}>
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
        <span className="zr-step-track pointer-events-none absolute top-1/2 right-[calc(var(--thumb)/2)] left-[calc(var(--thumb)/2)] -mt-1 h-2 rounded-full bg-control-active inset-ring-1 inset-ring-border @container" aria-hidden>
          <span className="zr-step-fill absolute inset-0 origin-left rounded-[inherit] bg-accent transition-transform duration-(--dur) ease-out [transform:scaleX(calc(var(--i)/var(--last)))] motion-reduce:transition-none" />
          {options.map((o, k) => (
            <span key={o.id} className="zr-step-dot absolute top-px left-[calc(var(--k)/var(--last)*100%)] -ml-0.75 size-1.5 rounded-full bg-fg-dim data-[reached]:bg-on-accent data-[reached]:opacity-70" data-reached={k <= index || undefined} style={{ "--k": k } as React.CSSProperties} />
          ))}
          <span className="zr-step-thumb absolute top-1/2 left-0 -mt-[calc(var(--thumb)/2)] -ml-[calc(var(--thumb)/2)] size-(--thumb) transition-transform duration-(--dur) ease-out [transform:translateX(calc(var(--i)/var(--last)*100cqw))] motion-reduce:transition-none"><span className="zr-step-knob block size-full rounded-full bg-on-accent shadow-knob ring-0 ring-accent-soft transition-[transform,box-shadow] duration-(--dur-fast) ease-out group-hover/step:ring-4 group-has-[input:focus-visible]/step:ring-4 group-hover/step:[transform:scale(1.12)] group-has-[input:active]/step:[transform:scale(0.94)] motion-reduce:transition-none" /></span>
        </span>
      </div>
      <span className="zr-step-value w-13 flex-none text-right text-small whitespace-nowrap text-fg" aria-hidden>{current}</span>
    </div>
  )
}
