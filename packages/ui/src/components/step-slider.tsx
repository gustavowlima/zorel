export interface StepSliderProps {
  /** The accessible name of the slider. */
  label: string
  /** The stops in order; the first is the leftmost. */
  options: Array<{ id: string; label: string }>
  value: string
  onChange: (id: string) => void
}

/**
 * A discrete slider: a thumb that snaps to one stop per option, the track filled up to it, the picked name at the right.
 * A real `<input type="range">` (arrows, Home/End, drag, click on the track and the platform's screen reader support) laid
 * invisibly over a drawn track, so the thumb can ease with a transform instead of jumping.
 */
export function StepSlider({ label, options, value, onChange }: StepSliderProps) {
  const last = options.length - 1
  const index = Math.max(0, options.findIndex((o) => o.id === value))
  const current = options[index]?.label ?? ""
  return (
    <div className="zr-step">
      <div className="zr-step-control" style={{ "--i": index, "--last": last } as React.CSSProperties}>
        <input
          type="range"
          className="zr-step-input"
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
        <span className="zr-step-track" aria-hidden>
          <span className="zr-step-fill" />
          {options.map((o, k) => (
            <span key={o.id} className="zr-step-dot" data-reached={k <= index || undefined} style={{ "--k": k } as React.CSSProperties} />
          ))}
          <span className="zr-step-thumb"><span className="zr-step-knob" /></span>
        </span>
      </div>
      <span className="zr-step-value" aria-hidden>{current}</span>
    </div>
  )
}
