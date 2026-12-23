import type { Ctx, Draw } from "./pipeline"

// The icons whose geometry comes from the owner's reference drawings (24 canvas, live 4.5..19.5). Written in that space and sized by `c.own*`,
// which maps them onto the live area of the shipped 24 drawing.

// hexagon (pointy top), vertical edges at cx +- hw, corners cut with Q (cut length d)
export const hexPath = (hw: number, R: number, d: number, cx: number, cy: number, e = R / 2) => {
  const v = [[cx, cy - R], [cx + hw, cy - e], [cx + hw, cy + e], [cx, cy + R], [cx - hw, cy + e], [cx - hw, cy - e]] as const
  let o = ""
  v.forEach((p, i) => {
    const a = v[(i + 5) % 6]!, b = v[(i + 1) % 6]!
    const t = (q: readonly [number, number]): [number, number] => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); return [p[0] + ((q[0] - p[0]) * d) / L, p[1] + ((q[1] - p[1]) * d) / L] }
    const s = t(a), n = t(b)
    o += `${i ? "L" : "M"}${s[0].toFixed(2)} ${s[1].toFixed(2)}Q${p[0]} ${p[1]} ${n[0].toFixed(2)} ${n[1].toFixed(2)}`
  })
  return o + "Z"
}
const along = (a: readonly [number, number], b: readonly [number, number], r: number) => {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
  return `M${(a[0] + u[0]! * r).toFixed(2)} ${(a[1] + u[1]! * r).toFixed(2)}L${(b[0] - u[0]! * r).toFixed(2)} ${(b[1] - u[1]! * r).toFixed(2)}`
}
const BELL = "M5.25 16.5H18.75Q17.5 15.25 17.5 13.5V10.5Q17.5 5.75 12.25 5.75H11.75Q6.5 5.75 6.5 10.5V13.5Q6.5 15.25 5.25 16.5Z"
const sortAsc: Draw = (c) => c.ownPath("M7.5 19.25V4.75M4 8.25L7.5 4.75L11 8.25M14 7H17M14 12H18.5M14 17H20")
const node = [[6.5, 12], [17.5, 6.5], [17.5, 17.5]] as const

export const OWNER: Record<string, Draw> = {
  search: (c) => {
    c.ownCircle(10.25, 10.25, 6)
    c.ownPath("M14.75 14.75L19.25 19.25")
  },
  filter: (c) => c.ownPath("M4.75 5.6Q4.75 4.75 5.6 4.75H18.4Q19.25 4.75 19.25 5.6Q19.25 6.1 18.9 6.45L14 11.8V17.75Q14 19.25 12.5 19.25H11.5Q10 19.25 10 17.75V11.8L5.1 6.45Q4.75 6.1 4.75 5.6Z"),
  "sort-asc": sortAsc,
  "sort-desc": (c) => {
    const from = c.el.length
    sortAsc(c)
    c.mirrorY(from)
  },
  plus: (c) => c.ownPath("M12.25 5.25V19.25M5.25 12.25H19.25"),
  trash: (c) => {
    c.ownPath("M4.5 6.5H19.5M9.25 6.5V5.25Q9.25 4.25 10.25 4.25H13.75Q14.75 4.25 14.75 5.25V6.5M6.25 6.5L6.95 18.4Q7.05 19.75 8.4 19.75H15.6Q16.95 19.75 17.05 18.4L17.75 6.5M10.25 10.25V16M13.75 10.25V16")
  },
  bell: (c) => c.ownPath(`${BELL}M10 19Q12 20.5 14 19M12.25 4.25V5.75`),
  sliders: (c) => {
    c.ownPath("M4.5 7H12.75M17.25 7H19.5M4.5 12H6.75M11.25 12H19.5M4.5 17H13.75M18.25 17H19.5")
    c.ownCircle(15, 7, 2.25)
    c.ownCircle(9, 12, 2.25)
    c.ownCircle(16, 17, 2.25)
  },
  // a cog: eight trapezoid teeth on a round body, a ring in the middle (raw 24 coordinates, computed once from the angles)
  gear: (c) => {
    const pt = (deg: number, r: number) => `${+(12 + r * Math.cos((deg * Math.PI) / 180)).toFixed(2)} ${+(12 + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)}`
    let d = ""
    for (let i = 0; i < 8; i++) {
      const a = i * 45
      d += `${i === 0 ? "M" : "L"}${pt(a - 14, 6.25)}L${pt(a - 9, 8)}L${pt(a + 9, 8)}L${pt(a + 14, 6.25)}`
    }
    d += "Z"
    c.ownPath(d)
    c.ownCircle(12, 12, 2.75)
  },
  // roof with eaves and walls that stop exactly on it; raw 24 coordinates so the roof passes through the wall tops
  house: (c) => c.raw("M3.25 10.75L12 4.25L20.75 10.75M5.25 9.25V19A1.25 1.25 0 0 0 6.5 20.25H9.75V16.5A0.75 0.75 0 0 1 10.5 15.75H13.5A0.75 0.75 0 0 1 14.25 16.5V20.25H17.5A1.25 1.25 0 0 0 18.75 19V9.25"),
  list: (c) => {
    for (const y of [7, 12, 17]) {
      c.ownCircle(5.25, y, 0.5)
      c.ownPath(`M9.75 ${y}H19.5`)
    }
  },
  "grid-2x2": (c) => {
    for (const [x, y] of [[5, 4.75], [13.75, 4.75], [5, 14], [13.75, 14]] as const) c.ownPath(`M${x + 1} ${y}H${x + 4.25}Q${x + 5.25} ${y} ${x + 5.25} ${y + 1}V${y + 4.25}Q${x + 5.25} ${y + 5.25} ${x + 4.25} ${y + 5.25}H${x + 1}Q${x} ${y + 5.25} ${x} ${y + 4.25}V${y + 1}Q${x} ${y} ${x + 1} ${y}Z`)
  },
  folder: (c) => c.ownPath("M4.75 7.5Q4.75 5.75 6.5 5.75H9.4Q10.1 5.75 10.55 6.3L11.6 7.6Q11.95 8 12.5 8H17.5Q19.25 8 19.25 9.75V16.75Q19.25 18.5 17.5 18.5H6.5Q4.75 18.5 4.75 16.75Z"),
  agent: (c) => {
    // hexagon ring with an open hexagon inside (the honeycomb of the logo), both on the canvas centre
    const hex = (r: number) => [0, 1, 2, 3, 4, 5].map((i): [number, number] => [8 + r * Math.cos(((-90 + 60 * i) * Math.PI) / 180), 8 + r * Math.sin(((-90 + 60 * i) * Math.PI) / 180)])
    c.body(hex(6), ["M", "M", "M", "M", "M", "M"])
    const [t, , br, b, bl, tl] = hex(2.5)
    c.open([t!, tl!, bl!, b!, br!, [br![0], 7.25]], [0, "T", "T", "T", "T", 0])
  },
  comment: (c) => c.ownPath("M6.5 5H17.5Q19.25 5 19.25 6.75V12.25Q19.25 14 17.5 14H12L8.25 18V14H6.5Q4.75 14 4.75 12.25V6.75Q4.75 5 6.5 5Z"),
  share: (c) => {
    for (const n of node) c.ownCircle(n[0], n[1], 2.25)
    c.ownPath(along(node[0], node[1], 2.25) + along(node[0], node[2], 2.25))
  },
  people: (c) => {
    c.ownCircle(9, 8.5, 2.25)
    c.ownPath("M4.75 19.25V17.25Q4.75 14.75 7.25 14.75H10.75Q13.25 14.75 13.25 17.25V19.25")
    c.ownCircle(16.75, 7.5, 2)
    c.ownPath("M16.5 13.75H17Q19.25 13.75 19.25 16V19.25")
  },
  check: (c) => c.ownPath("M5 12.5L9.5 17L19 7.5")
}
