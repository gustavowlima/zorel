import type { Ctx, Draw } from "./pipeline.ts"
import { rot } from "./icons-shell.ts"

const bars = (c: Ctx, axis: "v" | "h", edge: number, a: [number, number], b: [number, number]) => {
  // alignment: a guide line on `edge` and two solid bars; v = bars are horizontal (guide is vertical)
  if (axis === "v") {
    c.line(edge, 2, edge, 14)
    c.solid(a[0], 4, a[1], 7, ["T", "T", "T", "T"])
    c.solid(b[0], 9, b[1], 12, ["T", "T", "T", "T"])
  } else {
    c.line(2, edge, 14, edge)
    c.solid(4, a[0], 7, a[1], ["T", "T", "T", "T"])
    c.solid(9, b[0], 12, b[1], ["T", "T", "T", "T"])
  }
}
const hexPts = (cx: number, cy: number, r: number): [number, number][] => [0, 1, 2, 3, 4, 5].map((i) => [cx + r * Math.cos(((-90 + 60 * i) * Math.PI) / 180), cy + r * Math.sin(((-90 + 60 * i) * Math.PI) / 180)])
const status = (inner: Draw): Draw => (c) => {
  c.circle(8, 8, 6)
  inner(c)
}

export const BOARD: Record<string, Draw> = {
  // a pointer reads small beside full shapes: drawn a little larger around the centre
  cursor: (c) => c.optical(() => c.body([[2.75, 2.5], [13.5, 7.25], [8.75, 8.75], [7.25, 13.75]], ["S", "S", "S", "S"]), 1.08),
  // pan the canvas: four arrows out of the centre (a box with lines read as a basket)
  move: (c) => {
    c.line(8, 2, 8, 14)
    c.line(2, 8, 14, 8)
    c.open([[6.25, 3.75], [8, 2], [9.75, 3.75]])
    c.open([[6.25, 12.25], [8, 14], [9.75, 12.25]])
    c.open([[3.75, 6.25], [2, 8], [3.75, 9.75]])
    c.open([[12.25, 6.25], [14, 8], [12.25, 9.75]])
  },
  // the shapes tool: a square and a circle, apart
  shapes: (c) => {
    c.box(2, 2, 7, 7, "S")
    c.circle(10.75, 10.75, 3.25)
  },
  // the connector tool: an elbow from a start point to an arrow head
  connector: (c) => {
    c.dot(3, 13, true)
    c.open([[3, 11], [3, 5.5], [13.5, 5.5]], [0, "M", 0])
    c.open([[11.25, 3.25], [13.5, 5.5], [11.25, 7.75]])
  },
  hand: (c) => {
    c.box(2.5, 7.5, 13.5, 14, "M")
    c.line(5.25, 4.5, 5.25, 7.5)
    c.line(8, 2.5, 8, 7.5)
    c.line(10.75, 4.5, 10.75, 7.5)
  },
  note: (c) => {
    c.body([[2, 2.5], [14, 2.5], [14, 9.5], [9.5, 14], [2, 14]], ["M", "M", "T", "M", "M"])
    // the fold ends exactly on the cut diagonal
    c.open([[9.75, 13.75], [9.75, 10.75], [12.75, 10.75]], [0, "T", 0])
  },
  rectangle: (c) => c.box(2.5, 3.5, 13.5, 12.5, "S"),
  ellipse: (c) => {
    const x1 = c.P(2), x2 = c.P(14), y = c.P(8), rx = (x2 - x1) / 2, ry = c.L(4.5)
    c.bodyD(`M${x1} ${y}A${rx} ${ry} 0 1 0 ${x2} ${y}A${rx} ${ry} 0 1 0 ${x1} ${y}Z`)
  },
  diamond: (c) => c.body([[8, 2], [14, 8], [8, 14], [2, 8]], ["S", "S", "S", "S"]),
  // a frame on the board: a box with its name label above (a hash read as a hashtag)
  frame: (c) => {
    c.line(2.5, 2.5, 7, 2.5)
    c.box(2.5, 5.5, 13.5, 13.5, "S")
  },
  curve: (c) => {
    c.open([[3, 12.5], [3, 6], [8, 9], [13, 3.5]], [0, 4, 4, 0])
    c.dot(3, 12.5, true)
    c.dot(13, 3.5, true)
  },
  group: (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.solid(4.5, 4.5, 8, 8, ["T", "T", "T", "T"])
      c.solid(8.5, 8.5, 11.5, 11.5, ["T", "T", "T", "T"])
  }),
  ungroup: (c) => {
    c.box(2, 2, 6.75, 6.75, "S")
    c.box(9.25, 9.25, 14, 14, "S")
  },
  "bring-to-front": (c) => {
    c.open([[9.5, 2], [2, 2], [2, 9.5]], [0, "S", 0])
    c.box(6.5, 6.5, 14, 14, "S")
  },
  "send-to-back": (c) => {
    c.open([[14, 6.5], [14, 14], [6.5, 14]], [0, "S", 0])
    c.box(2, 2, 9.5, 9.5, "S")
  },
  "align-objects-left": (c) => bars(c, "v", 2.5, [4.5, 13], [4.5, 9.5]),
  "align-objects-center": (c) => bars(c, "v", 8, [3, 13], [5, 11]),
  "align-objects-right": (c) => bars(c, "v", 13.5, [3, 11.5], [6.5, 11.5]),
  "align-objects-top": (c) => bars(c, "h", 2.5, [4.5, 13], [4.5, 9.5]),
  "align-objects-middle": (c) => bars(c, "h", 8, [3, 13], [5, 11]),
  "align-objects-bottom": (c) => bars(c, "h", 13.5, [3, 11.5], [6.5, 11.5]),
  "distribute-h": (c) => {
    c.line(2.5, 2, 2.5, 14)
    c.line(13.5, 2, 13.5, 14)
    c.solid(6.5, 4, 9.5, 12, ["T", "T", "T", "T"])
  },
  "distribute-v": (c) => {
    c.line(2, 2.5, 14, 2.5)
    c.line(2, 13.5, 14, 13.5)
    c.solid(4, 6.5, 12, 9.5, ["T", "T", "T", "T"])
  },
  "corner-radius": (c) => c.open([[14, 3], [3, 3], [3, 14]], [0, 8, 0]),
  // embedded content: a window with code brackets (a box with a dash meant nothing)
  embed: (c) => {
    c.box(2, 3, 14, 13, "M")
    c.open([[6.25, 6.25], [4.75, 8], [6.25, 9.75]])
    c.open([[9.75, 6.25], [11.25, 8], [9.75, 9.75]])
  },
  pencil: (c) => {
    c.body([[10.5, 2.5], [13.5, 5.5], [5.5, 13.5], [2.5, 13.5], [2.5, 10.5]], ["S", "S", "S", "T", "S"])
    c.line(8.5, 4.5, 11.5, 7.5)
  },
  "comment-plus": (c) => c.cutShape(2, 14, [[2, 2], [2, 10.5], [5.5, 10.5], [5.5, 14], [8.5, 10.5], [14, 10.5]], ["L", "L", "T", "T", "T", "L"]),
  "comment-plus-inside": (c) => {
    c.body([[2, 2], [14, 2], [14, 10.5], [8.5, 10.5], [5.5, 14], [5.5, 10.5], [2, 10.5]], ["L", "L", "L", "T", "T", "T", "L"])
    c.plus(8, 6.25, c.by(1.5, 1.75, 2))
  },
  "comment-pin": (c) => c.body([[2, 2], [14, 2], [14, 14], [2, 14]], [6, 6, 6, 0]),
  locate: (c) => {
    c.circle(8, 8, 3.5)
    c.line(8, 2, 8, 4)
    c.line(8, 12, 8, 14)
    c.line(2, 8, 4, 8)
    c.line(12, 8, 14, 8)
  },
  person: (c) => {
    c.circle(8, 5, 2.25)
    c.open([[3.25, 14], [3.25, 12.75], [5.5, 10.5], [10.5, 10.5], [12.75, 12.75], [12.75, 14]], [0, "S", "M", "M", "S", 0])
  },
  info: status((c) => {
    c.line(8, 8.5, 8, 11.25)
    c.dot(8, 5.25, false)
  }),
  success: status((c) => c.open([[5.25, 8.25], [7.25, 10.25], [10.75, 6.25]])),
  error: status((c) => {
    c.line(5.75, 5.75, 10.25, 10.25)
    c.line(10.25, 5.75, 5.75, 10.25)
  }),
  warning: (c) => {
    c.body([[8, 2.5], [14, 13.5], [2, 13.5]], ["M", "M", "M"])
    // the stem only: a dot under it would sit closer than the gap to the base
    c.line(8, c.by(8.4, 7.7, 7.6), 8, c.by(10.8, 11, 11.2))
  },
  ban: (c) => {
    c.circle(8, 8, 6)
    c.line(3.75, 3.75, 12.25, 12.25)
  },
  "panel-left": (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.line(6, 2, 6, 14)
  }),
  "panel-right": (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.line(10, 2, 10, 14)
  }),
  "panel-top": (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.line(2, 6, 14, 6)
  }),
  "panel-bottom": (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.line(2, 10, 14, 10)
  }),
  maximize: (c) => {
    c.open([[2.5, 6], [2.5, 2.5], [6, 2.5]], [0, "S", 0])
    c.open([[10, 2.5], [13.5, 2.5], [13.5, 6]], [0, "S", 0])
    c.open([[13.5, 10], [13.5, 13.5], [10, 13.5]], [0, "S", 0])
    c.open([[6, 13.5], [2.5, 13.5], [2.5, 10]], [0, "S", 0])
  },
  fit: (c) => {
    c.open([[2.5, 6], [2.5, 2.5], [6, 2.5]], [0, "S", 0])
    c.open([[10, 2.5], [13.5, 2.5], [13.5, 6]], [0, "S", 0])
    c.open([[13.5, 10], [13.5, 13.5], [10, 13.5]], [0, "S", 0])
    c.open([[6, 13.5], [2.5, 13.5], [2.5, 10]], [0, "S", 0])
    c.line(5.5, 8, 10.5, 8)
  },
  collapse: (c) => {
    c.open([[4.5, 3], [8, 6.5], [11.5, 3]])
    c.open([[4.5, 13], [8, 9.5], [11.5, 13]])
  },
  globe: (c) => {
    c.circle(8, 8, 6)
    c.line(2, 8, 14, 8)
    const w = c.by(2, 1.75, 2)
    for (const [s, y0, y1, y2] of [[-1, 2, 4.5, 8], [1, 2, 4.5, 8], [-1, 14, 11.5, 8], [1, 14, 11.5, 8]] as const) c.open([[8, y0], [8 + s * w, y1], [8 + s * w, y2]], [0, "M", 0])
  },
  "cloud-off": (c) => {
    c.bodyD(`M${c.P(4.5)} ${c.P(12.5)}A${c.L(2.5)} ${c.L(2.5)} 0 0 1 ${c.P(4.9)} ${c.P(7.6)}A${c.L(3.5)} ${c.L(3.5)} 0 0 1 ${c.P(11.1)} ${c.P(7.4)}A${c.L(2.6)} ${c.L(2.6)} 0 0 1 ${c.P(11.5)} ${c.P(12.5)}Z`)
    c.slash(2.5, 2.5, 13.5, 13.5)
  },
}
