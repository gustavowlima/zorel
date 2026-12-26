import type { Ctx, Draw } from "./pipeline"

type N = readonly (readonly [number, number])[]
/** rotate nominal points by k quarter turns (clockwise) around the centre of the 16 space */
export const rot = (pts: N, k: number): [number, number][] =>
  pts.map(([x, y]) => {
    let a = x - 8, b = y - 8
    for (let i = 0; i < k; i++) [a, b] = [-b, a]
    return [a + 8, b + 8]
  })

// a circular arc with an arrowhead at its end (the turn arrows): centre (8,8) in nominal space, angles in degrees clockwise from +x, dir 1 = clockwise
const turn = (c: Ctx, from: number, sweep: number, dir: 1 | -1, withHead = true, r = 4.75) => {
  const cx = c.S / 2, cy = c.S / 2, R = c.L(r), pt = (a: number): [number, number] => [+(cx + R * Math.cos((a * Math.PI) / 180)).toFixed(2), +(cy + R * Math.sin((a * Math.PI) / 180)).toFixed(2)]
  const to = from + dir * sweep, [x1, y1] = pt(from), [x2, y2] = pt(to)
  let d = `M${x1} ${y1}A${R} ${R} 0 ${sweep > 180 ? 1 : 0} ${dir === 1 ? 1 : 0} ${x2} ${y2}`
  if (withHead) {
    const th = (to * Math.PI) / 180, tx = dir * -Math.sin(th), ty = dir * Math.cos(th), hl = c.by(2.9, 2.75, 2.5) * c.sc
    for (const k of [-1, 1]) {
      const a = Math.atan2(-ty, -tx) + (k * Math.PI) / c.by(2.7, 3.2, 3.2)
      d += `M${x2} ${y2}L${+(x2 + hl * Math.cos(a)).toFixed(2)} ${+(y2 + hl * Math.sin(a)).toFixed(2)}`
    }
  }
  c.el.push(`<path d="${d}"/>`)
}
// an arc that runs into a square corner (reload): the corner sits top right for (1, 1), mirrored by `mx` and turned over by `my`
const cornered = (c: Ctx, my: 1 | -1, mx: 1 | -1, sweep: number) => {
  const mid = c.S / 2, R = c.L(5), arm = c.L(3), end = -30, at = (a: number) => [R * Math.cos((a * Math.PI) / 180), R * Math.sin((a * Math.PI) / 180)] as const
  const xy = (x: number, y: number) => `${+(mid + mx * x).toFixed(2)} ${+(mid + my * y).toFixed(2)}`
  // the corner's two arms sit on the grid; the arc's radius takes up the difference
  const [x1, y1] = at(end - sweep), [x2, y2] = at(end).map((v) => Math.sign(v) * (Math.round((Math.abs(v) - 0.25) / 0.5) * 0.5 + 0.25)) as [number, number]
  c.el.push(`<path d="M${xy(x1, y1)}A${R} ${R} 0 ${sweep > 180 ? 1 : 0} ${mx * my} ${xy(x2, y2)}M${xy(x2, y2 - arm)}V${+(mid + my * y2).toFixed(2)}H${+(mid + mx * (x2 - arm)).toFixed(2)}"/>`.replace(` ${mx * my} `, ` ${mx * my === 1 ? 1 : 0} `))
}
const zoom = (minus: boolean): Draw => (c) => {
  const k = c.circle(6.75, 6.75, 4.5, { whole: true })
  const e = c.P(13), a = c.by(1.5, 1.75, 2)
  c.el.push(`<path d="M${+(k.x + k.r * 0.7071).toFixed(2)} ${+(k.y + k.r * 0.7071).toFixed(2)}L${e} ${e}M${k.x - a} ${k.y}H${k.x + a}${minus ? "" : `M${k.x} ${k.y - a}V${k.y + a}`}"/>`)
}
const EYE = "M2 8C4 4.5 5.5 3.75 8 3.75S12 4.5 14 8C12 11.5 10.5 12.25 8 12.25S4 11.5 2 8Z"

const chevron = (k: number): Draw => (c) => c.open(rot([[5.5, 3], [10.5, 8], [5.5, 13]], k))
const arrow = (k: number): Draw => (c) => {
  c.open(rot([[3, 8], [13, 8]], k))
  c.open(rot([[8.5, 3.5], [13, 8], [8.5, 12.5]], k))
}
const sort = (up: boolean): Draw => (c) => {
  c.open(up ? [[4.5, 13], [4.5, 3]] : [[4.5, 3], [4.5, 13]])
  c.open(up ? [[2, 5.5], [4.5, 3], [7, 5.5]] : [[2, 10.5], [4.5, 13], [7, 10.5]])
  const lens = up ? [2, 3.5, 5] : [5, 3.5, 2]
  ;[4, 8, 12].forEach((y, i) => c.line(8.5, y, 8.5 + lens[i]!, y))
}

export const SHELL: Record<string, Draw> = {
  "chevron-right": chevron(0),
  "chevron-down": chevron(1),
  "chevron-left": chevron(2),
  "chevron-up": chevron(3),
  "arrow-right": arrow(0),
  "arrow-down": arrow(1),
  "arrow-left": arrow(2),
  "arrow-up": arrow(3),
  "arrow-up-right": (c) => {
    c.line(4, 12, 12, 4)
    c.open([[6, 4], [12, 4], [12, 10]])
  },
  "corner-down-right": (c) => {
    c.open([[3, 3], [3, 9], [12, 9]], [0, "M", 0])
    c.open([[9, 6], [12, 9], [9, 12]])
  },
  "corner-up-left": (c) => {
    c.open([[13, 13], [13, 7], [4, 7]], [0, "M", 0])
    c.open([[7, 4], [4, 7], [7, 10]])
  },
  close: (c) => {
    c.line(3.5, 3.5, 12.5, 12.5)
    c.line(12.5, 3.5, 3.5, 12.5)
  },
  clock: (c) => {
    c.circle(8, 8, 6)
    c.open([[8, 4.5], [8, 8], [10.5, 9.5]])
  },
  checkbox: (c) => {
    c.box(2.5, 2.5, 13.5, 13.5, "M")
    c.open([[5.25, 8.25], [7.25, 10.25], [10.75, 5.75]])
  },
  select: (c) => {
    c.circle(8, 8, 6)
    c.open([[5.5, 7], [8, 9.5], [10.5, 7]])
  },
  minus: (c) => c.line(3, 8, 13, 8),
  more: (c) => [3.5, 8, 12.5].forEach((x) => c.dot(x, 8)),
  grip: (c) => [5.5, 10.5].forEach((x) => [3.5, 8, 12.5].forEach((y) => c.dot(x, y))),
  dot: (c) => c.solidDisc(8, 8, 2.5),
  "zoom-in": zoom(false),
  "zoom-out": zoom(true),
  eye: (c) => {
    c.bodyD(c.abs(EYE))
    c.dot(8, 8, true)
  },
  "eye-off": (c) => {
    c.bodyD(c.abs(EYE))
    c.slash(3, 13.5, 13, 2.5)
  },
  lock: (c) => {
    c.box(3, 7, 13, 14, "M")
    c.open([[5.5, 7], [5.5, 2.5], [10.5, 2.5], [10.5, 7]], [0, "L", "L", 0])
    c.dot(8, 10.5)
  },
  unlock: (c) => {
    c.box(3, 7, 13, 14, "M")
    c.open([[5.5, 7], [5.5, 2.5], [10.5, 2.5], [10.5, 4.5]], [0, "L", "L", 0])
    c.dot(8, 10.5)
  },
  link: (c) => {
    c.open([[6.5, 5], [2, 5], [2, 11], [6.5, 11]], [0, "L", "L", 0])
    c.open([[9.5, 5], [14, 5], [14, 11], [9.5, 11]], [0, "L", "L", 0])
    c.line(5.75, 8, 10.25, 8)
  },
  unlink: (c) => {
    c.open([[6, 5], [2, 5], [2, 11], [6, 11]], [0, "L", "L", 0])
    c.open([[10, 5], [14, 5], [14, 11], [10, 11]], [0, "L", "L", 0])
  },
  "external-link": (c) => {
    c.open([[6.5, 3], [3, 3], [3, 13], [13, 13], [13, 9.5]], [0, "S", "S", "S", 0])
    c.line(7.5, 8.5, 13, 3)
    c.open([[10, 3], [13, 3], [13, 6]])
  },
  copy: (c) => {
    c.box(6, 6, 14, 14, "S")
    c.open([[10, 2], [4, 2], [2, 4], [2, 10]], [0, "S", "S", 0])
  },
  clipboard: (c) => {
    c.box(3, 4, 13, 14, "M")
    c.open([[5.5, 4], [5.5, 2.25], [10.5, 2.25], [10.5, 4]], [0, "S", "S", 0])
  },
  paste: (c) => {
    c.box(3, 4, 13, 14, "M")
    c.open([[5.5, 4], [5.5, 2.25], [10.5, 2.25], [10.5, 4]], [0, "S", "S", 0])
    c.line(8, 7, 8, 10.5)
    c.open([[5.75, 8.25], [8, 10.5], [10.25, 8.25]])
  },
  scissors: (c) => {
    c.circle(4.25, 11.5, 1.5)
    c.circle(11.75, 11.5, 1.5)
    c.line(5.5, 10, 12.5, 2.5)
    c.line(10.5, 10, 3.5, 2.5)
  },
  eraser: (c) => c.optical(() => {
      c.body([[8.75, 2.75], [13.25, 7.25], [8, 12.5], [3.5, 8]], ["S", "S", "S", "S"])
      c.line(6.125, 5.375, 10.625, 9.875)
  }, 1.12),
  // a shaft that turns back in a half circle (the polyline corners read as a broken hexagon)
  undo: (c) => {
    c.open([[5.5, 3.75], [3, 6.25], [5.5, 8.5]])
    c.el.push(`<path d="M${c.P(3)} ${c.P(6.25)}H${c.P(9.75)}A${c.L(3.25)} ${c.L(3.25)} 0 0 1 ${c.P(9.75)} ${c.P(12.75)}H${c.P(6)}"/>`)
  },
  redo: (c) => {
    c.open([[10.5, 3.75], [13, 6.25], [10.5, 8.5]])
    c.el.push(`<path d="M${c.P(13)} ${c.P(6.25)}H${c.P(6.25)}A${c.L(3.25)} ${c.L(3.25)} 0 0 0 ${c.P(6.25)} ${c.P(12.75)}H${c.P(10)}"/>`)
  },
  "rotate-left": (c) => cornered(c, 1, -1, 285),
  "rotate-right": (c) => cornered(c, 1, 1, 285),
  refresh: (c) => {
    cornered(c, 1, 1, 145)
    cornered(c, -1, -1, 145)
  },
  history: (c) => {
    turn(c, 30, 250, -1)
    c.open([[8, 6.25], [8, 8], [9.25, 8.75]])
  },
  download: (c) => {
    c.open([[2.5, 10], [2.5, 12], [4, 13.5], [12, 13.5], [13.5, 12], [13.5, 10]], [0, "S", "S", "S", "S", 0])
    c.line(8, 2.5, 8, 10)
    c.open([[5, 7.5], [8, 10.5], [11, 7.5]])
  },
  upload: (c) => {
    c.open([[2.5, 10], [2.5, 12], [4, 13.5], [12, 13.5], [13.5, 12], [13.5, 10]], [0, "S", "S", "S", "S", 0])
    c.line(8, 10.5, 8, 3)
    c.open([[5, 5.5], [8, 2.5], [11, 5.5]])
  },
}

// shared rotation by -45 degrees about the centre, for the chain links (drawn free of the grid: diagonals are antialiased anyway)
const rotf = (x: number, y: number): [number, number] => {
  const a = -Math.PI / 4, dx = x - 8, dy = y - 8
  return [8 + dx * Math.cos(a) - dy * Math.sin(a), 8 + dx * Math.sin(a) + dy * Math.cos(a)]
}
