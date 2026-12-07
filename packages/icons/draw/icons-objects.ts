import type { Ctx, Draw } from "./pipeline.ts"

// Objects of the general set (stage 3a): files and places, devices, status and run controls, tools, search options.
// Same rules as the other sources: nominal 16 space, snapped by the pipeline; curves are free of the grid, straight runs are not.

const rad = (d: number) => (d * Math.PI) / 180
/** a point on a circle (already sized coordinates), angle in degrees clockwise from the +x axis */
const on = (cx: number, cy: number, r: number, deg: number): [number, number] => [+(cx + r * Math.cos(rad(deg))).toFixed(2), +(cy + r * Math.sin(rad(deg))).toFixed(2)]
/** an open circular arc as a path (sized coordinates) */
const arc = (c: Ctx, cx: number, cy: number, r: number, from: number, to: number, large: boolean) => {
  const [x1, y1] = on(cx, cy, r, from)
  const [x2, y2] = on(cx, cy, r, to)
  c.el.push(`<path d="M${x1} ${y1}A${r} ${r} 0 ${large ? 1 : 0} 1 ${x2} ${y2}"/>`)
}
/** a closed outline made of already-sized points (the former solid polygon) */
const solidPoly = (c: Ctx, pts: readonly (readonly [number, number])[], radii: Parameters<Ctx["d"]>[1]) =>
  c.el.push(`<path d="${c.d(pts.map(([x, y]) => c.pt(x, y)), radii, true)}"/>`)

const node = (c: Ctx, x: number, y: number) => c.circle(x, y, 1.5)

export const OBJECTS: Record<string, Draw> = {
  archive: (c) => {
    c.box(2, 2, 14, 6.5, "S")
    c.open([[3.5, 6.5], [3.5, 14], [12.5, 14], [12.5, 6.5]], [0, "M", "M", 0])
    c.line(6.5, 10, 9.5, 10)
  },
  package: (c) => {
    c.box(2, 2.5, 14, 13.5, "M")
    c.line(8, 2.5, 8, 7.5)
  },
  brain: (c) => {
    // two lobes, four curves a side, mirrored about the centre line
    c.bodyD(c.abs("M8 3.75C7.25 2.5 5 2.5 4.5 4C3 4.25 2.25 5.75 2.75 7C2 8 2.25 9.75 3.5 10.25C3.75 12 5.5 13 7 12.5C7.25 13.25 7.75 13.5 8 13.5C8.25 13.5 8.75 13.25 9 12.5C10.5 13 12.25 12 12.5 10.25C13.75 9.75 14 8 13.25 7C13.75 5.75 13 4.25 11.5 4C11 2.5 8.75 2.5 8 3.75Z"))
    c.line(8, 3.75, 8, 13.5)
  },
  "match-case": (c) => {
    c.open([[2, 12.5], [4.5, 4], [7, 12.5]], [0, "T", 0])
    c.line(3, 9.5, 6, 9.5)
    c.circle(12, 10.75, 1.75)
  },
  "whole-word": (c) => {
    c.line(2.5, 3, 2.5, 13)
    c.line(13.5, 3, 13.5, 13)
    c.solid(5.5, 6.5, 10.5, 9.5, ["T", "T", "T", "T"])
  },
  regex: (c) => {
    c.line(10, 2.75, 10, 9.25)
    c.free(() => {
      const [x, y] = [c.P(10), c.P(6)], a = c.L(3.25)
      const k = a * 0.5, h = a * 0.866
      c.el.push(`<path d="M${f(x - h)} ${f(y - k)}L${f(x + h)} ${f(y + k)}M${f(x - h)} ${f(y + k)}L${f(x + h)} ${f(y - k)}"/>`)
    })
    c.dot(4.5, 11.5, true)
  },
  // three full-length bars (as short solids they shrank to ticks)
  chart: (c) => {
    c.line(3.5, 13.5, 3.5, 8)
    c.line(8, 13.5, 8, 2.5)
    c.line(12.5, 13.5, 12.5, 5.5)
  },
  help: (c) => {
    c.circle(8, 8, 6)
    c.el.push(`<path d="M${c.P(6.5)} ${c.P(6.25)}A${c.L(1.5)} ${c.L(1.5)} 0 0 1 ${c.P(9.5)} ${c.P(6.25)}C${c.P(9.5)} ${c.P(7.5)} ${c.P(8)} ${c.P(7.5)} ${c.P(8)} ${c.P(7.7)}"/>`)
    c.dot(8, 10.9)
  },
  stop: (c) => {
    c.circle(8, 8, 6)
    c.solid(6, 6, 10, 10, ["T", "T", "T", "T"])
  },
  chip: (c) => {
    c.box(4, 4, 12, 12, "S")
    c.solid(6.5, 6.5, 9.5, 9.5, ["T", "T", "T", "T"])
    for (const v of [6.5, 9.5]) {
      c.line(v, 2, v, 4)
      c.line(v, 12, v, 14)
      c.line(2, v, 4, v)
      c.line(12, v, 14, v)
    }
  },
  diff: (c) => {
    c.body([[3, 2], [9.5, 2], [13, 5.5], [13, 14], [3, 14]], ["M", "T", "T", "M", "M"])
    c.plus(8, 6.5, c.by(1.25, 1.5, 1.75))
    c.line(6, 11, 10, 11)
  },
  "folder-open": (c) => {
    c.open([[12.5, 8.25], [12.5, 5.25], [7.75, 5.25], [6, 3], [2, 3], [2, 8.25]], [0, "S", "T", "T", "S", 0])
    c.body([[2, 8.25], [14, 8.25], [12.5, 13.5], [2, 13.5]], [0, "S", "S", "S"])
  },
  gauge: (c) => {
    const cx = c.P(8), cy = c.P(8.5), r = c.L(5.75)
    arc(c, cx, cy, r, 135, 45, true)
    c.line(8, 8.5, 10.25, 6.25)
  },
  branch: (c) => {
    node(c, 4.5, 3.5)
    node(c, 4.5, 12.5)
    node(c, 11.5, 4.5)
    c.line(4.5, 5, 4.5, 11)
    c.open([[11.5, 6], [11.5, 8], [4.5, 8]], [0, "M", 0])
  },
  "pull-request": (c) => {
    node(c, 4, 3.5)
    node(c, 4, 12.5)
    node(c, 12, 12.5)
    c.line(4, 5, 4, 11)
    c.open([[12, 11], [12, 6], [8, 6]], [0, "M", 0])
    c.open([[9.75, 4.25], [8, 6], [9.75, 7.75]])
  },
  inbox: (c) => {
    c.body([[2.5, 8.5], [4.5, 3], [11.5, 3], [13.5, 8.5], [13.5, 14], [2.5, 14]], ["S", "S", "S", "S", "M", "M"])
    c.open([[2.5, 8.5], [5.5, 8.5], [6.5, 10.5], [9.5, 10.5], [10.5, 8.5], [13.5, 8.5]], [0, "S", "S", "S", "S", 0])
  },
  key: (c) => {
    c.circle(5, 8, 2.75)
    c.line(7.75, 8, 13.5, 8)
    c.line(10.5, 8, 10.5, 10.75)
    c.line(13.5, 8, 13.5, 10.25)
  },
  laptop: (c) => {
    c.box(3.5, 2.5, 12.5, 10, "M")
    c.line(2, 13, 14, 13)
  },
  layers: (c) => {
    c.body([[8, 2.5], [14, 6], [8, 9.5], [2, 6]], ["S", "S", "S", "S"])
    c.open([[2, 9.5], [8, 13], [14, 9.5]], [0, "S", 0])
  },
  mail: (c) => {
    c.box(2, 3.5, 14, 12.5, "M")
    c.open([[2.5, 4.5], [8, 8.75], [13.5, 4.5]], [0, "S", 0])
  },
  paperclip: (c) => {
    c.el.push(`<path d="M${c.P(8)} ${c.P(10)}V${c.P(5.5)}A${c.L(1.5)} ${c.L(1.5)} 0 0 1 ${c.P(11)} ${c.P(5.5)}V${c.P(11)}A${c.L(3)} ${c.L(3)} 0 0 1 ${c.P(5)} ${c.P(11)}V${c.P(4.5)}"/>`)
  },
  pause: (c) => {
    // two full-height lines: as short solids they came out lighter and smaller than their neighbours
    c.line(5.5, 3, 5.5, 13)
    c.line(10.5, 3, 10.5, 13)
  },
  play: (c) => c.optical(() => solidPoly(c, [[5, 3.5], [12.5, 8], [5, 12.5]], ["S", "S", "S"]), 1.15),
  pin: (c) => {
    c.body([[5.5, 2.5], [10.5, 2.5], [10.5, 6], [12.5, 9], [3.5, 9], [5.5, 6]], ["S", "S", "S", "S", "S", "S"])
    c.line(8, 9, 8, 14)
  },
  "pin-off": (c) => {
    c.body([[5.5, 2.5], [10.5, 2.5], [10.5, 6], [12.5, 9], [3.5, 9], [5.5, 6]], ["S", "S", "S", "S", "S", "S"])
    c.line(8, 9, 8, 14)
    c.slash(3, 13.5, 13, 2.5)
  },
  plug: (c) => {
    c.box(4, 6, 12, 10.5, "M")
    c.line(6.5, 2, 6.5, 6)
    c.line(9.5, 2, 9.5, 6)
    c.line(8, 10.5, 8, 14)
  },
  puzzle: (c) => {
    // a square with a knob on the top and one on the right; the knobs are arcs (free of the grid), the straight runs are snapped
    const x1 = c.P(2.5), x2 = c.P(11), y1 = c.P(5), y2 = c.P(14)
    const ta = c.P(5.75), tb = c.P(9.25), ra = c.P(7.75), rb = c.P(11.25), rr = c.L(2)
    c.bodyD(`M${x1} ${y1}H${ta}A${rr} ${rr} 0 1 1 ${tb} ${y1}H${x2}V${ra}A${rr} ${rr} 0 1 1 ${x2} ${rb}V${y2}H${x1}Z`)
  },
  repeat: (c) => {
    c.open([[3, 7], [3, 5], [13, 5]], [0, "M", 0])
    c.open([[10.75, 2.75], [13, 5], [10.75, 7.25]])
    c.open([[13, 9], [13, 11], [3, 11]], [0, "M", 0])
    c.open([[5.25, 8.75], [3, 11], [5.25, 13.25]])
  },
  save: (c) => {
    c.body([[2.5, 2.5], [10.5, 2.5], [13.5, 5.5], [13.5, 13.5], [2.5, 13.5]], ["M", "T", "M", "M", "M"])
    c.open([[5.5, 2.5], [5.5, 5.5], [9.5, 5.5], [9.5, 2.5]], [0, "T", "T", 0])
    c.open([[5, 13.5], [5, 9.5], [11, 9.5], [11, 13.5]], [0, "T", "T", 0])
  },
  send: (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.line(8, 11, 8, 5)
      c.open([[5.5, 7.5], [8, 5], [10.5, 7.5]])
  }),
  server: (c) => {
    c.box(2, 2, 14, 6.5, "S")
    c.box(2, 9.5, 14, 14, "S")
    // at 14 the box is too short for a mark and its gaps
    if (c.S === 24) {
      c.line(4.75, 4.25, 6.25, 4.25)
      c.line(4.75, 11.75, 6.25, 11.75)
    }
  },
  shield: (c) => c.bodyD(c.abs("M8 2L13 3.75L13 8C13 11 10.5 12.75 8 14C5.5 12.75 3 11 3 8L3 3.75Z")),
  "shield-check": (c) => {
    c.bodyD(c.abs("M8 2L13 3.75L13 8C13 11 10.5 12.75 8 14C5.5 12.75 3 11 3 8L3 3.75Z"))
    c.open([[5.5, 8], [7.25, 9.75], [10.5, 6.25]])
  },
  "shield-alert": (c) => {
    c.bodyD(c.abs("M8 2L13 3.75L13 8C13 11 10.5 12.75 8 14C5.5 12.75 3 11 3 8L3 3.75Z"))
    c.line(8, c.by(5.1, 4.75, 4.75), 8, 7)
    c.dot(8, 10.25)
  },
  smartphone: (c) => {
    c.box(4.5, 2, 11.5, 14, "M")
    c.dot(8, 10.75)
  },
  split: (c) => {
    c.open([[2.5, 8], [7, 8]])
    c.open([[7, 8], [9.5, 4], [13, 4]], [0, "M", 0])
    c.open([[7, 8], [9.5, 12], [13, 12]], [0, "M", 0])
    c.open([[11, 2], [13, 4], [11, 6]])
    c.open([[11, 10], [13, 12], [11, 14]])
  },
  "terminal-window": (c) => {
    c.box(2, 2.5, 14, 13.5, "M")
    c.open([[5, 6], [7.5, 8.25], [5, 10.5]])
    c.line(9, 10.75, 11.5, 10.75)
  },
  terminal: (c) => c.optical(() => {
      c.open([[3.5, 4.5], [7, 8], [3.5, 11.5]])
      c.line(8.5, 12, 12.5, 12)
  }, 1.15),
  sun: (c) => {
    c.circle(8, 8, 2)
    c.line(8, 2, 8, 3.25)
    c.line(8, 12.75, 8, 14)
    c.line(2, 8, 3.25, 8)
    c.line(12.75, 8, 14, 8)
    c.free(() => {
      const cx = c.P(8), q = (v: number) => Math.round((v * c.sc) / 0.5) * 0.5, d = q(3.4), e = q(4.3)
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const [x1, y1, x2, y2] = [cx + sx * d, cx + sy * d, cx + sx * e, cx + sy * e]
        c.el.push(`<path d="M${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}"/>`)
      }
    })
  },
  wrench: (c) => {
    c.free(() => {
      const cx = c.P(10.25), cy = c.P(5.75), r = c.L(3)
      arc(c, cx, cy, r, 0, 270, true)
      const [sx, sy] = on(cx, cy, r, 135)
      c.el.push(`<path d="M${sx} ${sy}L${c.P(3.5)} ${c.P(12.5)}"/>`)
    })
  },
  bolt: (c) => c.optical(() => c.body([[9.5, 2], [3.5, 9.25], [7.75, 9.25], [6.5, 14], [12.5, 6.75], [8.25, 6.75]], ["T", "T", "T", "T", "T", "T"]), 1.12)
}

const f = (n: number) => +n.toFixed(2)
