import type { Draw } from "./pipeline.ts"

const heading = (digit: 1 | 2 | 3): Draw => (c) => {
  c.line(2.5, 3, 2.5, 13)
  c.line(6.5, 3, 6.5, 13)
  c.line(2.5, 8, 6.5, 8)
  if (digit === 1) {
    c.line(12, 5.5, 12, 12)
    c.open([[10.25, 7.25], [12, 5.5]])
  } else if (digit === 2) c.open([[10, 6.25], [13, 6.25], [13, 8.5], [10, 12], [13, 12]], [0, "T", "T", "T", 0])
  else {
    c.open([[10, 5.5], [13, 5.5], [11.25, 8.5], [13, 10.5], [13, 11], [10, 12]], [0, "T", "S", "S", "T", 0])
  }
}
const align = (kind: "left" | "center" | "right"): Draw => (c) => {
  const spans: [number, number][] = [[2.5, 13.5], [2.5, 9], [2.5, 11.5]]
  const centred = spans.map(([a, b]): [number, number] => (kind === "left" ? [a, b] : kind === "right" ? [16 - b, 16 - a] : [8 - (b - a) / 2, 8 + (b - a) / 2]))
  ;[4, 8, 12].forEach((y, i) => c.line(centred[i]![0], y, centred[i]![1], y))
}
const rowCol = (vertical: boolean, first: boolean): Draw => (c) => c.optical(() => {
  c.box(2, 2, 14, 14, "L")
  // a half is too small for a plus with its gaps: a dot ring stands for it at every size (ICONS.md, Modifier)
  const mark = (x: number, y: number) => c.dot(x, y, true)
  // at 20 and 16 a half cannot hold the dot and its gaps: the divider moves instead and the narrow side is the new one
  const at = c.S !== 24 ? (first ? 5.25 : 10.75) : 8
  if (vertical) {
    c.line(at, 2, at, 14)
    if (c.S === 24) mark(first ? 5 : 11, 8)
  } else {
    c.line(2, at, 14, at)
    if (c.S === 24) mark(8, first ? 5 : 11)
  }
})

export const DOC: Record<string, Draw> = {
  bold: (c) => {
    c.line(4.5, 2.5, 4.5, 13.5)
    c.open([[4.5, 2.5], [9.5, 2.5], [9.5, 8]], [0, "L", 0])
    c.open([[4.5, 8], [10, 8], [11.5, 9.5], [11.5, 12], [10, 13.5], [4.5, 13.5]], [0, "S", "S", "S", "S", 0])
  },
  italic: (c) => {
    c.line(8.5, 2.5, 12.5, 2.5)
    c.line(3.5, 13.5, 7.5, 13.5)
    c.line(10.5, 2.5, 5.5, 13.5)
  },
  underline: (c) => {
    c.open([[4.5, 2], [4.5, 8.5], [11.5, 8.5], [11.5, 2]], [0, "L", "L", 0])
    c.line(3, 13.5, 13, 13.5)
  },
  strikethrough: (c) => {
    c.line(2.5, 8, 13.5, 8)
    c.free(() => {
      c.el.push(`<path d="${c.abs("M5.5 5C5.5 3.5 6.5 2.5 8 2.5C9.5 2.5 10.5 3.25 10.75 4.5")}"/>`)
      c.el.push(`<path d="${c.abs("M5.25 11.5C5.5 12.75 6.5 13.5 8 13.5C9.5 13.5 10.5 12.75 10.5 11.5")}"/>`)
    })
  },
  "heading-1": heading(1),
  "heading-2": heading(2),
  "heading-3": heading(3),
  "list-ordered": (c) => {
    ;[4, 8, 12].forEach((y) => {
      c.line(2.5, y, 4.5, y)
      c.line(7.5, y, 13.5, y)
    })
  },
  "list-check": (c) => {
    // two rows, the same check on each, symmetric about the centre; raw 24 coordinates so both checks snap alike
    for (const y of [6.75, 17.25]) c.raw(`M3.25 ${y}L5.25 ${y + 2}L8.75 ${y - 2.5}M12 ${y}H20.75`)
  },
  // two quote marks: a round head with a tail that curls down (a ring on a stick read as a lollipop)
  quote: (c) => {
    for (const x of [5, 11]) {
      c.circle(x, 6, 1.75)
      c.el.push(`<path d="M${c.P(x + 1.75)} ${c.P(6)}Q${c.P(x + 3)} ${c.P(10.5)} ${c.P(x)} ${c.P(13.5)}"/>`)
    }
  },
  code: (c) => {
    c.open([[6, 4.5], [2.5, 8], [6, 11.5]])
    c.open([[10, 4.5], [13.5, 8], [10, 11.5]])
  },
  pilcrow: (c) => {
    c.open([[8.5, 2.5], [6, 2.5], [3.5, 5], [6, 7.5], [8.5, 7.5]], [0, "M", "M", "M", 0])
    c.line(8.5, 2.5, 8.5, 13.5)
    c.line(12, 2.5, 12, 13.5)
    c.line(8.5, 2.5, 12, 2.5)
  },
  text: (c) => {
    c.line(3, 3.5, 13, 3.5)
    c.line(8, 3.5, 8, 13)
  },
  "text-color": (c) => {
    c.open([[4, 10], [8, 2.5], [12, 10]], [0, "S", 0])
    c.line(5.75, 7.5, 10.25, 7.5)
    c.solid(2.5, 12, 13.5, 14, ["T", "T", "T", "T"])
  },
  highlighter: (c) => {
    c.body([[9.5, 2.25], [13, 5.75], [7.5, 11.25], [4, 7.75]], ["S", "S", "S", "S"])
    c.line(2.5, 14, 8, 14)
  },
  "paint-bucket": (c) => {
    c.body([[2.5, 8.5], [6.5, 4], [11, 8.5], [7, 13]], ["S", "S", "S", "S"])
    c.open([[6.5, 4], [6.5, 2.5]])
    c.circle(13, 13, 1.25)
  },
  "align-left": align("left"),
  "align-center": align("center"),
  "align-right": align("right"),
  "wrap-text": (c) => {
    c.line(3, 3.25, 13, 3.25)
    c.open([[3, 7], [11, 7], [12.5, 9], [11, 11], [6, 11]], [0, "M", "M", "M", 0])
    c.open([[7.25, 9.75], [6, 11], [7.25, 12.25]])
  },
  "clear-format": (c) => {
    c.line(3, 3.5, 13, 3.5)
    c.line(8, 3.5, 8, 9)
    c.line(3.5, 13, 12.5, 6)
  },
  mention: (c) => {
    c.circle(8, 8, 6)
    c.circle(6.75, 8, 1.25)
    c.line(10.75, 6.75, 10.75, 9.25)
  },
  hash: (c) => {
    c.free(() => {
      c.line(6.5, 2.5, 5.5, 13.5)
      c.line(10.5, 2.5, 9.5, 13.5)
    })
    c.line(3, 6, 13, 6)
    c.line(3, 10.5, 13, 10.5)
  },
  database: (c) => {
    const x1 = c.P(3), x2 = c.P(13), rx = (x2 - x1) / 2, ry = c.L(2)
    const yT = c.P(4.5), yM = c.P(8.25), yB = c.P(11.5)
    c.bodyD(`M${x1} ${yT}A${rx} ${ry} 0 1 0 ${x2} ${yT}A${rx} ${ry} 0 1 0 ${x1} ${yT}ZM${x1} ${yT}V${yB}A${rx} ${ry} 0 0 0 ${x2} ${yB}V${yT}`)
    c.el.push(`<path d="M${x1} ${yM}A${rx} ${ry} 0 0 0 ${x2} ${yM}"/>`)
  },
  sigma: (c) => c.open([[12, 3.5], [4, 3.5], [8.5, 8], [4, 12.5], [12, 12.5]], [0, "S", "S", "S", 0]),
  "decimals-fewer": (c) => {
    c.line(4.5, 4.5, 13, 4.5)
    c.open([[6.25, 2.75], [4.5, 4.5], [6.25, 6.25]])
    c.dot(3.5, 12)
    c.circle(9.75, 11.25, 2.25)
  },
  "decimals-more": (c) => {
    c.line(3, 4.5, 11.5, 4.5)
    c.open([[9.75, 2.75], [11.5, 4.5], [9.75, 6.25]])
    c.dot(3.5, 12)
    c.circle(9.75, 11.25, 2.25)
  },
  freeze: (c) => {
    c.line(8, 2, 8, 14)
    c.free(() => {
      c.line(2.8, 5, 13.2, 11)
      c.line(2.8, 11, 13.2, 5)
    })
  },
  "grid-3x3": (c) => c.optical(() => {
      c.box(2, 2, 14, 14, "L")
      c.line(6, 2, 6, 14)
      c.line(10, 2, 10, 14)
      c.line(2, 6, 14, 6)
      c.line(2, 10, 14, 10)
  }),
  "column-left": rowCol(true, true),
  "column-right": rowCol(true, false),
  "row-above": rowCol(false, true),
  "row-below": rowCol(false, false),
  width: (c) => {
    c.line(3, 8, 13, 8)
    c.open([[5.5, 5], [2.5, 8], [5.5, 11]])
    c.open([[10.5, 5], [13.5, 8], [10.5, 11]])
  },
}
