// An agent's face, as the web and the phone draw it: a rounded square tinted with its colour and two eyes. The eyes' shape
// comes from the name, so the same agent looks the same everywhere. All in a 24 by 24 box.

type Eye = { x: number; y: number; width: number; height: number; rx: number }
export type Eyes = { rects: Eye[] } | { path: string; stroke: number }

const pair = (left: number, right: number, y: number, width: number, height: number, rx: number): Eyes => ({ rects: [left, right].map((x) => ({ x, y, width, height, rx })) })

export const EYES = {
  bars: pair(7, 14, 8.5, 3, 7, 1.5),
  round: pair(6.2, 13.2, 9.7, 4.6, 4.6, 2.3),
  arches: { path: "M5.8 13.5a2.9 2.9 0 0 1 5.6 0M12.6 13.5a2.9 2.9 0 0 1 5.6 0", stroke: 2.1 },
  squares: pair(6.3, 13.3, 9.8, 4.4, 4.4, 0.9),
  dashes: pair(5.8, 13.2, 10.7, 5, 2.6, 1.3)
} satisfies Record<string, Eyes>

export type EyeShape = keyof typeof EYES
const SHAPES = Object.keys(EYES) as EyeShape[]

/** Accents, case and outer spaces do not change who someone is. */
export function eyesOf(name: string): EyeShape {
  let hash = 2065 // this start and step spread common names evenly over the five shapes
  for (const ch of name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()) hash = (Math.imul(hash, 71) + (ch.codePointAt(0) ?? 0)) >>> 0
  return SHAPES[((hash ^ (hash >>> 13)) >>> 0) % SHAPES.length] as EyeShape
}

/** The part of the box a face shows: a small one comes closer, so its eyes stay legible. */
export const faceBox = (size: number) => (size < 20 ? "2 2 20 20" : "0 0 24 24")
