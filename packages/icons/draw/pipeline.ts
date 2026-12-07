// The drawing pipeline: every icon is authored once in a nominal 16 space (live box 2..14, centre 8) and drawn at each size
// through the grid rules of that size (ICONS.md, Rules). Output is the final SVG text of one icon at one size.
// One unit is one display pixel at the size the drawing is for. Stroke 1.5 everywhere, so a stroke centre line sits on .25 / .75
// and both of its edges land on device pixels at 2x. No fills, no solid parts: solid sources become outlines, lines or rings.
import { cutSub, emitSubs, parseD } from "./cut.ts"
export type DrawSize = 16 | 20 | 24
// one drawing, scaled by the browser to the display size (the outline set convention: 24 drawn, shown at 16 to 24)
export const DRAW_SIZES: readonly DrawSize[] = [24]
export const STROKE = 1.5

export type Spec = {
  S: DrawSize
  /** nominal live box 2..14 maps to the stroke-centre range [m0, m1] of this size */
  m0: number
  m1: number
  /** corner radii on the centre line: large (outer boxes), medium, small (inner parts), tiny */
  R: number
  rm: number
  rs: number
  rt: number
  /** radius of the stroked circle that stands for a dot, and for a bigger dot */
  dr: number
  dr2: number
  /** plus modifier: arm half length (centre line) and the radius of the gap cut around it in the base shape */
  pa: number
  prg: number
}

// 24 is the only drawing shipped: live 3.25..20.75 so the glyph keeps its size when shown at 16; 20 and 16 are kept for the checker's history only
export const SPECS: Readonly<Record<DrawSize, Spec>> = {
  24: { S: 24, m0: 3.25, m1: 20.75, R: 2.25, rm: 1.75, rs: 1.25, rt: 0.75, dr: 0.5, dr2: 0.75, pa: 2.5, prg: 6 },
  20: { S: 20, m0: 3.75, m1: 16.25, R: 2, rm: 1.5, rs: 1.0, rt: 0.75, dr: 0.5, dr2: 0.75, pa: 1.75, prg: 4.5 },
  16: { S: 16, m0: 2.25, m1: 13.75, R: 1.75, rm: 1.25, rs: 1.0, rt: 0.5, dr: 0.5, dr2: 0.5, pa: 1.5, prg: 4 }
}

const f = (n: number) => +n.toFixed(2)
export type Pt = readonly [number, number]
export type Rad = number | "L" | "M" | "S" | "T"
type Poly = readonly (readonly [number, number])[]

const grid = (v: number) => Math.round((v - 0.25) / 0.5) * 0.5 + 0.25

export class Ctx {
  readonly sp: Spec
  readonly S: DrawSize
  readonly sc: number
  readonly el: string[] = []
  snap = true
  /** optical scale around the centre (see `optical`) */
  k = 1
  constructor(size: DrawSize) {
    this.sp = SPECS[size]
    this.S = size
    this.sc = (this.sp.m1 - this.sp.m0) / 12
  }
  /** a per-size value: 16, 20, 24 */
  by<T>(a16: T, a20: T, a24: T): T {
    return this.S === 16 ? a16 : this.S === 20 ? a20 : a24
  }
  /** nearest grid point (.25 / .75); a tie goes towards the canvas centre so mirrored pairs stay mirrored; a value on the centre stays there, so a symmetric shape keeps its axis */
  private tie(v: number): number {
    if (Math.abs(v - this.S / 2) < 1e-9) return v
    const u = (v - 0.25) / 0.5
    const fl = Math.floor(u)
    if (Math.abs(u - fl - 0.5) > 1e-9) return grid(v)
    const up = fl * 0.5 + 0.75, dn = fl * 0.5 + 0.25, c = this.S / 2
    return Math.abs(up - c) <= Math.abs(dn - c) + 1e-9 ? up : dn
  }
  /** a stroke-centre coordinate: nominal 16 space -> this size, snapped to the stroke grid */
  P = (v: number): number => {
    const m = this.S / 2 + (v - 8) * this.sc * this.k
    return f(this.snap ? this.tie(m) : m)
  }
  /** a length (radius, arm) scaled to this size, in steps of .25 */
  L = (v: number): number => f(Math.max(0.25, this.snap ? Math.round((v * this.sc * this.k) / 0.25) * 0.25 : v * this.sc * this.k))
  /** draws `fn` scaled around the centre: a square that fills the whole live box reads bigger than a circle or a glyph of the same extent */
  optical(fn: (c: Ctx) => void, k = 0.9) {
    this.k = k
    try {
      fn(this)
    } finally {
      this.k = 1
    }
  }
  /** kept for the sources: the edge of a former solid part, now a stroke-centre coordinate */
  F = (v: number): number => this.P(v)
  rad = (r: Rad): number => {
    if (typeof r === "number") return r * this.sc
    const s = this.sp
    return r === "L" ? s.R : r === "M" ? s.rm : r === "S" ? s.rs : s.rt
  }
  pt = (x: number, y: number): Pt => [this.P(x), this.P(y)]
  free<T>(fn: () => T): T {
    this.snap = false
    try {
      return fn()
    } finally {
      this.snap = true
    }
  }

  /** rounded polyline through already-sized points */
  d(pts: Pt[], radii: Rad[], closed: boolean): string {
    const n = pts.length
    const unit = (a: Pt, b: Pt) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy)
      return { u: [dx / l, dy / l] as const, l }
    }
    let out = ""
    for (let i = 0; i < n; i++) {
      const cur = pts[i]!
      const end = !closed && (i === 0 || i === n - 1)
      const r = end ? 0 : this.rad(radii[i] ?? 0)
      if (r <= 0) {
        out += `${i === 0 ? "M" : "L"}${f(cur[0])} ${f(cur[1])}`
        continue
      }
      const prev = pts[(i - 1 + n) % n]!, next = pts[(i + 1) % n]!
      const a = unit(cur, prev), b = unit(cur, next)
      const theta = Math.acos(Math.max(-1, Math.min(1, a.u[0] * b.u[0] + a.u[1] * b.u[1])))
      const iEnd = (j: number) => !closed && (j === 0 || j === n - 1)
      const capA = (iEnd((i - 1 + n) % n) ? 1 : 0.5) * a.l, capB = (iEnd((i + 1) % n) ? 1 : 0.5) * b.l
      const t = Math.min(r / Math.tan(theta / 2), capA, capB)
      const rr = t * Math.tan(theta / 2)
      const p1 = [cur[0] + a.u[0] * t, cur[1] + a.u[1] * t], p2 = [cur[0] + b.u[0] * t, cur[1] + b.u[1] * t]
      const cross = -a.u[0] * b.u[1] + a.u[1] * b.u[0]
      out += `${i === 0 ? "M" : "L"}${f(p1[0]!)} ${f(p1[1]!)}A${f(rr)} ${f(rr)} 0 0 ${cross > 0 ? 1 : 0} ${f(p2[0]!)} ${f(p2[1]!)}`
    }
    return out + (closed ? "Z" : "")
  }
  private nom(pts: Poly): Pt[] {
    return pts.map(([x, y]) => this.pt(x, y))
  }
  /** a closed outline */
  body(pts: Poly, radii: Rad[]) {
    this.el.push(`<path d="${this.d(this.nom(pts), radii, true)}"/>`)
  }
  bodyD(d: string) {
    this.el.push(`<path d="${d}"/>`)
  }
  /** an open line or polyline */
  open(pts: Poly, radii: Rad[] = []) {
    this.el.push(`<path d="${this.d(this.nom(pts), radii, false)}"/>`)
  }
  line(x1: number, y1: number, x2: number, y2: number) {
    this.open([[x1, y1], [x2, y2]])
  }
  /** a closed outline that is not the body */
  ring(pts: Poly, radii: Rad[]) {
    this.body(pts, radii)
  }
  boxPts(x1: number, y1: number, x2: number, y2: number): [number, number][] {
    return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
  }
  box(x1: number, y1: number, x2: number, y2: number, r: Rad) {
    this.body(this.boxPts(x1, y1, x2, y2), [r, r, r, r])
  }
  /** stroked circle with a common diameter (a multiple of .5) so both extremes of each axis sit on the grid; returns the sized centre and radius */
  circleAt(cx: number, cy: number, rad: number, whole = false) {
    const D = whole ? Math.max(1, Math.round(rad * 2)) : Math.max(0.5, Math.round((rad * 2) / 0.5) * 0.5)
    // a circle on the canvas centre keeps that centre; its radius goes to .25 / .75 so both extremes stay on the grid
    const mid = (v: number) => Math.abs(v - 8) < 1e-9
    const d = (mid(cx) || mid(cy)) && this.snap ? (Math.round((D / 2 - 0.25) / 0.5) * 0.5 + 0.25) * 2 : D
    const axis = (v: number) => {
      const m = this.S / 2 + (v - 8) * this.sc
      return mid(v) ? m : (this.snap ? this.tie(m - d / 2) : m - d / 2) + d / 2
    }
    const c = { x: f(axis(cx)), y: f(axis(cy)), r: d / 2 }
    this.el.push(`<circle cx="${c.x}" cy="${c.y}" r="${c.r}"/>`)
    return c
  }
  /** stroked circle, nominal radius */
  circle(cx: number, cy: number, r: number, opts: { body?: boolean; whole?: boolean } = {}) {
    return this.circleAt(cx, cy, r * this.sc, opts.whole)
  }
  /** a diagonal line from (x1,y1) to (x2,y2) that cuts what is already drawn: the shapes stop at a gap of 1 / 1.25 / 1.5 px from it, nothing crosses it */
  slash(x1: number, y1: number, x2: number, y2: number) {
    const a: Pt = this.pt(x1, y1), b: Pt = this.pt(x2, y2), R = STROKE + this.by(1, 1.25, 1.5)
    this.el.splice(0, this.el.length, ...this.el.flatMap((e) => {
      const m = /^<path d="([^"]*)"\/>$/.exec(e)
      if (!m) return [e]
      const pieces = parseD(m[1]!).flatMap((s) => cutSub(s, [a[0], a[1]], [b[0], b[1]], R))
      return pieces.length ? [`<path d="${emitSubs(pieces)}"/>`] : []
    }))
    this.open([[x1, y1], [x2, y2]])
  }
  /** a solid part of the old sources: now an outline (a ring-shaped box) when it is big enough to keep a hole, else a line along its long side */
  solid(x1: number, y1: number, x2: number, y2: number, radii: Rad[] = [0, 0, 0, 0]) {
    const w = (x2 - x1) * this.sc, h = (y2 - y1) * this.sc
    if (Math.min(w, h) >= 4.75) return this.body(this.boxPts(x1, y1, x2, y2), radii.length ? radii : ["S", "S", "S", "S"])
    const s = Math.min(x2 - x1, y2 - y1) / 2
    if (w >= h) this.line(x1 + s, (y1 + y2) / 2, x2 - s, (y1 + y2) / 2)
    else this.line((x1 + x2) / 2, y1 + s, (x1 + x2) / 2, y2 - s)
  }
  /** a dot: a small stroked circle (a ring with no hole at this weight) */
  dot(x: number, y: number, big = false) {
    this.circleAt(x, y, big ? this.sp.dr2 : this.sp.dr)
  }
  /** a path in the owner's 24 space (live 4.5..19.5, absolute M L H V Q C Z): converted to the nominal space, then sized and snapped like every other source */
  own(d: string): string {
    const n = (v: number) => (v - 12) / 1.25 + 8
    let x = 0, y = 0
    const out = d.replace(/([MLHVQCZ])([^MLHVQCZ]*)/g, (_m, cmd: string, rest: string) => {
      const v = rest.match(/-?\d*\.?\d+/g)?.map(Number) ?? []
      if (cmd === "Z") return "Z"
      if (cmd === "H") { x = v[0]!; return `L${n(x)} ${n(y)}` }
      if (cmd === "V") { y = v[0]!; return `L${n(x)} ${n(y)}` }
      x = v[v.length - 2]!
      y = v[v.length - 1]!
      return cmd + v.map(n).join(" ")
    })
    return this.abs(out)
  }
  ownPath(d: string) {
    this.el.push(`<path d="${this.own(d)}"/>`)
  }
  /** a stroked circle in the owner's 24 space (centre and radius) */
  ownCircle(cx: number, cy: number, r: number) {
    return this.circleAt((cx - 12) / 1.25 + 8, (cy - 12) / 1.25 + 8, (r / 1.25) * this.sc)
  }
  /** a path in the coordinates of this size (already on the grid): for the details that need their own drawing at one size */
  raw(d: string) {
    this.el.push(`<path d="${d}"/>`)
  }
  rawCircle(cx: number, cy: number, r: number) {
    this.el.push(`<circle cx="${cx}" cy="${cy}" r="${r}"/>`)
  }
  /** mirror what was drawn since element `from` top to bottom (about the canvas centre; the grid is symmetric about it) */
  mirrorY(from: number) {
    const S = this.S
    for (let i = from; i < this.el.length; i++) {
      this.el[i] = this.el[i]!
        .replace(/ cy="([\d.]+)"/, (_m, v) => ` cy="${f(S - +v)}"`)
        .replace(/ d="([^"]*)"/, (_m, d: string) => ` d="${d.replace(/([MLHVQCZ])([^MLHVQCZ]*)/g, (_n, cmd: string, rest: string) => {
          const v = rest.match(/-?\d*\.?\d+/g)?.map(Number) ?? []
          if (cmd === "H" || cmd === "Z") return cmd + rest
          if (cmd === "V") return `V${f(S - v[0]!)}`
          return cmd + v.map((n, k) => (k % 2 ? f(S - n) : n)).join(" ")
        })}"`)
    }
  }
  /** a bigger dot of nominal radius: a stroked circle */
  solidDisc(x: number, y: number, r: number) {
    this.circle(x, y, r * 0.5)
  }
  /** a path string in nominal coordinates with absolute M/L/C/S/Q/T commands only: each coordinate pair goes through the sizing */
  abs(d: string): string {
    return d.replace(/([MLCSQTZ])([^MLCSQTZ]*)/g, (_m, cmd: string, rest: string) => {
      const n = rest.match(/-?\d*\.?\d+/g)?.map(Number) ?? []
      const out: number[] = []
      for (let i = 0; i < n.length; i += 2) out.push(this.P(n[i]!), this.P(n[i + 1]!))
      return cmd + out.join(" ")
    })
  }
  /** the plus modifier: arms through (cx, cy) */
  plus(cx: number, cy: number, a = this.sp.pa) {
    const x = this.P(cx), y = this.P(cy)
    this.el.push(`<path d="M${f(x - a)} ${y}H${f(x + a)}M${x} ${f(y - a)}V${f(y + a)}"/>`)
  }
  /** a shape whose top-right corner is cut out around the plus modifier: `mid` runs from the top-left corner round to the right edge; the stroke stops at the gap */
  cutShape(topY: number, rightX: number, mid: Poly, midRadii: Rad[]) {
    const px = this.P(11.5), py = this.P(4.5), rg = this.sp.prg
    const Y1 = this.P(topY), X2 = this.P(rightX)
    const dx = Math.sqrt(Math.max(0, rg * rg - (py - Y1) ** 2)), dy = Math.sqrt(Math.max(0, rg * rg - (X2 - px) ** 2))
    const start: Pt = [px - dx, Y1], end: Pt = [X2, py + dy]
    this.el.push(`<path d="${this.d([start, ...this.nom(mid), end], [0, ...midRadii, 0], false)}"/>`)
    this.plus(11.5, 4.5)
  }
  cutBox(x1: number, y1: number, x2: number, y2: number, r: Rad) {
    this.cutShape(y1, x2, [[x1, y1], [x1, y2], [x2, y2]], [r, r, r])
  }
  /** writes straight axis-aligned L segments as H / V */
  private tidy(d: string): string {
    let x = 0, y = 0
    return d.replace(/([MLHVQCSTAZ])([^MLHVQCSTAZ]*)/g, (_m, cmd: string, rest: string) => {
      const v = rest.match(/-?\d*\.?\d+/g)?.map(Number) ?? []
      if (cmd === "Z") return "Z"
      if (cmd === "H") { x = v[0]!; return `H${x}` }
      if (cmd === "V") { y = v[0]!; return `V${y}` }
      const nx = v[v.length - 2]!, ny = v[v.length - 1]!
      let out = _m
      if (cmd === "L" && v.length === 2) out = ny === y ? `H${nx}` : nx === x ? `V${ny}` : `L${nx} ${ny}`
      x = nx
      y = ny
      return out
    })
  }
  svg(): string {
    const els = this.el.map((e) => e.replace(/ d="([^"]*)"/, (_m, d: string) => ` d="${this.tidy(d)}"`))
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.S}" height="${this.S}" viewBox="0 0 ${this.S} ${this.S}" fill="none" stroke="currentColor" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round">${els.join("")}</svg>\n`
  }
}

export type Draw = (c: Ctx) => void
/** draws one icon at one size */
export const drawIcon = (fn: Draw, size: DrawSize): string => {
  const c = new Ctx(size)
  fn(c)
  return c.svg()
}
