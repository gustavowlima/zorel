/** The agent avatar's drawing, derived from the agent's name: three concentric pointy-top hexagon rings, some edges open.
 * Every letter is a number (a=1 … z=26, digits 27–36, anything else 37 + code point mod 60, so no name is ever empty). The first
 * word decides which edges are open, the other words which colour each ring takes, digits shift the openings. The same name
 * always gives the same drawing. */

/** Open the same edges left and right (a vertical mirror). Off (current): about ten times more distinct drawings and no face-like symmetry; on: calmer but Zorel reads as a smiley. */
const MIRROR = false

const isDigit = (x: number) => x >= 27 && x <= 36
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

const norm = (name: string) => name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
const value = (ch: string) => (/[a-z]/.test(ch) ? ch.charCodeAt(0) - 96 : /[0-9]/.test(ch) ? 27 + Number(ch) : 37 + (ch.codePointAt(0) ?? 0) % 60)

function identity(name: string) {
  const words = norm(name).split(/[\s\-_.]+/).filter(Boolean).map((w) => [...w].map(value))
  const first = words[0] ?? [1]
  const letters = first.filter((x) => !isDigit(x))
  const A = letters.length ? letters : first
  const rest = words.slice(1).flat().filter((x) => !isDigit(x))
  const B = rest.length ? rest : [...A].reverse()
  const D = words.flat().filter(isDigit).map((x) => x - 27)
  return { A, B, D, sumA: sum(A), sumB: sum(B) }
}

export interface Ring {
  /** Which of the six edges are drawn, from the top vertex clockwise. */
  edges: boolean[]
  /** Which of the four ring tones it takes (0 the hue, 1 a light tint, 2 a dark shade, 3 a softer light tint: all tones of the one hue, never white). */
  tone: number
}

/** The three rings of a name, outer first. */
export function ringsOf(name: string): Ring[] {
  const { A, B, D, sumA, sumB } = identity(name)
  const nA = A.length
  const sumD = sum(D) + D.length * 3
  const seed = (k: number) => ((A[k % nA] ?? 1) * (k + 3) + sumA + sumD + Math.floor(k / nA) * 7) % 97
  const order = [0, 1, 2, 3].map((i) => [i, (i * 7 + sumB + B.length) % 11] as const).sort((a, b) => a[1] - b[1] || a[0] - b[0]).map((x) => x[0])
  return [0, 1, 2].map((r) => {
    const edges = Array.from({ length: 6 }, (_, j) => seed(r * 6 + j) % 3 !== 0)
    const set = (j: number, on: boolean) => {
      edges[j] = on
      if (MIRROR) edges[5 - j] = on
    }
    if (MIRROR) for (let j = 0; j < 3; j++) edges[5 - j] = edges[j] as boolean
    if (edges.every(Boolean)) set((sumA + r * 2) % 3, false)
    if (edges.filter(Boolean).length < 2) set((sumA + r) % 3, true)
    return { edges, tone: order[r] as number }
  })
}

/** Ring radii and stroke by size: thin lines and narrow gaps vanish when small, so below 28px there are two ring and a thicker line. */
const TIERS = [
  { below: 28, radii: [36, 18], width: 10 },
  { below: 64, radii: [38, 25, 12], width: 6.6 },
  { below: Infinity, radii: [38, 25, 12], width: 5.8 }
] as const

const BACK_CORNER = 3

/** A pointy-top hexagon vertex of radius `r` around the 100×100 box's centre. */
export const vertex = (j: number, r: number): [number, number] => {
  const t = ((-90 + 60 * j) * Math.PI) / 180
  return [50 + Math.cos(t) * r, 50 + Math.sin(t) * r]
}

export function geometry(size: number) {
  const tier = TIERS.find((t) => size < t.below) ?? TIERS[2]
  const outer = tier.radii[0]
  const gap = (outer - tier.radii[1]) * 0.866 - tier.width
  // The background hexagon sits one ring-gap outside the outer ring: the same spacing as between the rings.
  const back = (outer * 0.866 + tier.width / 2 + gap - BACK_CORNER) / 0.866
  return { radii: tier.radii, width: tier.width, back, corner: BACK_CORNER }
}
