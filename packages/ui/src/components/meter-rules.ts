// The progress bar's colour rule (ported from the GPUI client's ui/meter.rs): a limit's fill is the calm green, the warning
// from 60% or when the pace crosses the limit, the danger from 80%.
export type MeterTone = "success" | "warning" | "danger"

/** Used from this share on, the fill is a warning; from `DANGER`, a danger. */
export const WARNING = 0.6
export const DANGER = 0.8

/** `used` is a share of the limit (0..1, more once over); `crosses` says the pace passes the limit. */
export function meterTone(used: number, crosses: boolean): MeterTone {
  if (used >= DANGER) return "danger"
  if (used >= WARNING || crosses) return "warning"
  return "success"
}

export const toneColor = (tone: MeterTone): string => `var(--color-${tone})`

/** A share clamped to 0..1 (NaN reads as 0). */
export const clampShare = (share: number): number => (Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 0)
