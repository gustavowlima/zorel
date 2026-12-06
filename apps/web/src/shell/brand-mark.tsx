/** The Zorel mark: a Z of seven pointy-top honeycomb cells (top row light, bottom row the action blue, the diagonal cell in the text colour).
 * Drawn in a 100×100 box with a small gap between cells; the same drawing as the app icon without its tile. */
const C = 15
const W = C * Math.sqrt(3)
const CELLS = [
  [-W, -1.5 * C, "top"], [0, -1.5 * C, "top"], [W, -1.5 * C, "top"],
  [W / 2, 0, "mid"],
  [-W, 1.5 * C, "bottom"], [0, 1.5 * C, "bottom"], [W, 1.5 * C, "bottom"]
] as const
const FILL = { top: "var(--color-accent-text)", mid: "currentColor", bottom: "var(--color-accent)" }

const hexagon = (cx: number, cy: number) =>
  Array.from({ length: 6 }, (_, j) => {
    const t = ((-90 + 60 * j) * Math.PI) / 180
    return `${(cx + Math.cos(t) * (C * 0.9 - 0.9)).toFixed(1)},${(cy + Math.sin(t) * (C * 0.9 - 0.9)).toFixed(1)}`
  }).join(" ")

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" aria-hidden>
      {CELLS.map(([x, y, tone]) => (
        <polygon key={`${x}-${y}`} points={hexagon(50 + x, 50 + y)} fill={FILL[tone]} stroke={FILL[tone]} strokeWidth={1.8} strokeLinejoin="round" />
      ))}
    </svg>
  )
}
