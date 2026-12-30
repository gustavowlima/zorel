export * from "@zorel/ui/memory-map"

/** A name under its point: where it is centred, and how much it matters. */
export interface Label { x: number; y: number; text: string; rank: number; /** Drawn whatever it covers (the point in focus and its neighbours). */ always?: boolean }

/** Which names fit: the ones that matter most first, each skipped when it would cover one already drawn. */
export function labelsThatFit(labels: readonly Label[]): Set<number> {
  const drawn: { x: number; y: number; half: number }[] = []
  const fit = new Set<number>()
  const order = labels.map((label, i) => ({ ...label, i })).sort((a, b) => Number(b.always ?? false) - Number(a.always ?? false) || b.rank - a.rank || a.i - b.i)
  for (const { x, y, text, always, i } of order) {
    const half = text.length * 3.5 + 4 // about 7px a letter at 13px
    if (!always && drawn.some((d) => Math.abs(d.x - x) < d.half + half && Math.abs(d.y - y) < 18)) continue
    drawn.push({ x, y, half })
    fit.add(i)
  }
  return fit
}
