// Zorel's mark, the original (apps/native/assets/logo.svg, the prototype and the native app draw it): the core, and two
// arcs that turn a quarter round it, one from the left up to a dot at the top, one from the right down to a dot at the
// bottom; all one color (the text color in the app). The app icon (apps/desktop/assets/icon.svg) and the favicon
// (apps/web/index.html) draw the same shape, white on the graphite tile; the opening draws it animated (onboarding.tsx).

/** The mark's geometry in its 100×100 box. */
export const MARK = { core: 11, width: 9, dot: 7 } as const
/** The two arcs: left round to the top, right round to the bottom (radius 32 around the core). */
export const MARK_ARCS = ["M18 50a32 32 0 0 1 32-32", "M82 50a32 32 0 0 1-32 32"] as const
/** The dots at the arcs' ends. */
export const MARK_DOTS = [
  [50, 18],
  [50, 82]
] as const

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" fill="none" aria-hidden="true" className={className}>
      <circle cx="50" cy="50" r={MARK.core} fill="currentColor" />
      {MARK_ARCS.map((d) => (
        <path key={d} d={d} stroke="currentColor" strokeWidth={MARK.width} />
      ))}
      {MARK_DOTS.map(([cx, cy]) => (
        <circle key={cy} cx={cx} cy={cy} r={MARK.dot} fill="currentColor" />
      ))}
    </svg>
  )
}
