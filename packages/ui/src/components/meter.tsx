// The progress bar (Usage's agents, accounts, limits, projects and the models' proportion): rounded, on the controls'
// tone. A limit follows the colour rule of meterRules.ts; where the pace leads is the same colour, light, behind the used
// part (never stripes); a share is always the accent; stacked parts lie side by side in their own colours. The fill moves
// by transform only, and not at all under reduced motion.
import { clampShare, meterTone, toneColor } from "./meter-rules.ts"

export type ProgressMeterProps =
  | { kind: "limit"; used: number; /** Where the current pace leads, as a share of the limit (above 1 it crosses). */ pace?: number; /** The pace empties the limit before it resets, with no projection drawn. */ crosses?: boolean; label?: string }
  | { kind: "share"; share: number; label?: string }
  | { kind: "stacked"; parts: Array<{ share: number; color: string }>; label: string }

const slide = (share: number) => ({ transform: `translateX(${(clampShare(share) - 1) * 100}%)` })

export function ProgressMeter(props: ProgressMeterProps) {
  if (props.kind === "stacked") {
    const parts = props.parts.filter((part) => part.share > 0)
    return (
      <span className="zr-pmeter zr-pmeter-stacked" role="img" aria-label={props.label}>
        {parts.map((part, n) => <span key={n} className="zr-pmeter-part" style={{ flexGrow: part.share, background: part.color }} />)}
      </span>
    )
  }
  if (props.kind === "share") {
    return (
      <span className="zr-pmeter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clampShare(props.share) * 100)} aria-label={props.label ?? `${Math.round(clampShare(props.share) * 100)}%`}>
        <span className="zr-pmeter-fill" style={{ ...slide(props.share), background: toneColor("accent") }} />
      </span>
    )
  }
  const crosses = (props.crosses ?? false) || (props.pace ?? 0) > 1
  const tone = meterTone(props.used, crosses)
  const color = toneColor(tone)
  const percent = Math.round(Math.max(0, props.used) * 100)
  return (
    <span className="zr-pmeter" data-tone={tone} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={props.label ?? `${percent}%`}>
      {props.pace !== undefined && clampShare(props.pace) > clampShare(props.used) && <span className="zr-pmeter-fill zr-pmeter-pace" style={{ ...slide(props.pace), background: color }} />}
      <span className="zr-pmeter-fill" style={{ ...slide(props.used), background: color }} />
    </span>
  )
}
