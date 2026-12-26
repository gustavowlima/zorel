// The progress bar (Usage's agents, accounts, limits, projects and the models' proportion): rounded, on the controls'
// tone. A limit follows the colour rule of meterRules.ts; where the pace leads is the same colour, light, behind the used
// part (never stripes); a share is no alarm and no action, so it takes the first series' colour; stacked parts lie side by side in their own colours. The fill moves
// by transform only, and not at all under reduced motion.
import { cx } from "../cx"
import { clampShare, meterTone, toneColor, type MeterTone } from "./meter-rules"

export type ProgressMeterProps = { className?: string } & (
  | { kind: "limit"; used: number; /** The tone when the caller has its own rule (so the bar, the figure and the dot agree); else the bar's own thresholds. */ tone?: MeterTone; /** Where the current pace leads, as a share of the limit (above 1 it crosses). */ pace?: number; /** The pace empties the limit before it resets, with no projection drawn. */ crosses?: boolean; label?: string }
  | { kind: "share"; share: number; label?: string; /** The fill; a quiet series colour by default. */ color?: string }
  | { kind: "stacked"; parts: Array<{ share: number; color: string }>; label: string }
)

const TRACK = "zr-pmeter relative block h-1.5 w-full min-w-0 flex-auto overflow-hidden rounded-full bg-control"
const FILL = "zr-pmeter-fill absolute inset-0 rounded-full transition-transform duration-200 ease-out motion-reduce:transition-none"

const slide = (share: number) => ({ transform: `translateX(${(clampShare(share) - 1) * 100}%)` })

export function ProgressMeter(props: ProgressMeterProps) {
  if (props.kind === "stacked") {
    const parts = props.parts.filter((part) => part.share > 0)
    return (
      <span className={cx(TRACK, "zr-pmeter-stacked flex gap-0.5", props.className)} role="img" aria-label={props.label}>
        {parts.map((part, n) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts have no id and colours can repeat; their order is the data
          <span key={n} className="zr-pmeter-part block h-full min-w-0 basis-0" style={{ flexGrow: part.share, background: part.color }} />
        ))}
      </span>
    )
  }
  if (props.kind === "share") {
    return (
      // biome-ignore lint/a11y/useSemanticElements: <meter> cannot hold the sliding fill element this bar is drawn with
      <span className={cx(TRACK, props.className)} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clampShare(props.share) * 100)} aria-label={props.label ?? `${Math.round(clampShare(props.share) * 100)}%`}>
        <span className={FILL} style={{ ...slide(props.share), background: props.color ?? "var(--color-series-1)" }} />
      </span>
    )
  }
  const crosses = (props.crosses ?? false) || (props.pace ?? 0) > 1
  const tone = props.tone ?? meterTone(props.used, crosses)
  const color = toneColor(tone)
  const percent = Math.round(Math.max(0, props.used) * 100)
  return (
    // biome-ignore lint/a11y/useSemanticElements: <meter> cannot hold the sliding fill elements this bar is drawn with
    <span className={cx(TRACK, props.className)} data-tone={tone} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={props.label ?? `${percent}%`}>
      {props.pace !== undefined && clampShare(props.pace) > clampShare(props.used) && <span className={cx(FILL, "zr-pmeter-pace opacity-30")} style={{ ...slide(props.pace), background: color }} />}
      <span className={FILL} style={{ ...slide(props.used), background: color }} />
    </span>
  )
}
