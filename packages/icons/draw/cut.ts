// Cuts a drawn path where it comes within a distance of a line (the gap round a slash, ICONS.md Modifier): the result is the open rest of the path.
// Only M/L/H/V/C/S/Q/A/Z in absolute form (what the pipeline writes); arcs become cubic curves.
type Pt = [number, number]
type Seg = { t: "L" | "C"; p: Pt[] }
type Sub = { start: Pt; segs: Seg[]; closed: boolean }
const f = (n: number) => +n.toFixed(2)

const arcToC = (a: Pt, rx: number, ry: number, large: number, sweep: number, b: Pt): Seg[] => {
  const dx2 = (a[0] - b[0]) / 2, dy2 = (a[1] - b[1]) / 2
  const lam = (dx2 * dx2) / (rx * rx) + (dy2 * dy2) / (ry * ry)
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam) }
  const sq = Math.max(0, (rx * rx * ry * ry - rx * rx * dy2 * dy2 - ry * ry * dx2 * dx2) / (rx * rx * dy2 * dy2 + ry * ry * dx2 * dx2))
  const co = (large === sweep ? -1 : 1) * Math.sqrt(sq)
  const cxp = (co * rx * dy2) / ry, cyp = (-co * ry * dx2) / rx
  const cx = cxp + (a[0] + b[0]) / 2, cy = cyp + (a[1] + b[1]) / 2
  const a1 = Math.atan2((dy2 - cyp) / ry, (dx2 - cxp) / rx)
  let da = Math.atan2((-dy2 - cyp) / ry, (-dx2 - cxp) / rx) - a1
  if (sweep && da < 0) da += 2 * Math.PI
  if (!sweep && da > 0) da -= 2 * Math.PI
  const n = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 2) - 1e-6)), step = da / n, k = (4 / 3) * Math.tan(step / 4), out: Seg[] = []
  for (let i = 0; i < n; i++) {
    const t1 = a1 + step * i, t2 = t1 + step
    const p1: Pt = [cx + rx * Math.cos(t1), cy + ry * Math.sin(t1)], p2: Pt = [cx + rx * Math.cos(t2), cy + ry * Math.sin(t2)]
    out.push({ t: "C", p: [[p1[0] - k * rx * Math.sin(t1), p1[1] + k * ry * Math.cos(t1)], [p2[0] + k * rx * Math.sin(t2), p2[1] - k * ry * Math.cos(t2)], i === n - 1 ? b : p2] })
  }
  return out
}

export function parseD(d: string): Sub[] {
  const tok = d.match(/[MLHVQCSTAZ]|-?\d*\.?\d+/g)!, subs: Sub[] = []
  let i = 0, cur: Pt = [0, 0], sub!: Sub, cmd = "", ctl: Pt = [0, 0], prev = ""
  const num = () => +tok[i++]!
  const q2c = (a: Pt, c: Pt, e: Pt): Seg => ({ t: "C", p: [[a[0] + (2 / 3) * (c[0] - a[0]), a[1] + (2 / 3) * (c[1] - a[1])], [e[0] + (2 / 3) * (c[0] - e[0]), e[1] + (2 / 3) * (c[1] - e[1])], e] })
  while (i < tok.length) {
    if (/[A-Z]/.test(tok[i]!)) cmd = tok[i++]!
    if (cmd === "M") { cur = [num(), num()]; sub = { start: cur, segs: [], closed: false }; subs.push(sub); cmd = "L" }
    else if (cmd === "L") { const e: Pt = [num(), num()]; sub.segs.push({ t: "L", p: [e] }); cur = e }
    else if (cmd === "H") { const e: Pt = [num(), cur[1]]; sub.segs.push({ t: "L", p: [e] }); cur = e }
    else if (cmd === "V") { const e: Pt = [cur[0], num()]; sub.segs.push({ t: "L", p: [e] }); cur = e }
    else if (cmd === "Q") { const c: Pt = [num(), num()], e: Pt = [num(), num()]; sub.segs.push(q2c(cur, c, e)); cur = e; ctl = c }
    else if (cmd === "T") { const c: Pt = prev === "Q" || prev === "T" ? [2 * cur[0] - ctl[0], 2 * cur[1] - ctl[1]] : cur, e: Pt = [num(), num()]; sub.segs.push(q2c(cur, c, e)); cur = e; ctl = c }
    else if (cmd === "C") { const a: Pt = [num(), num()], b: Pt = [num(), num()], e: Pt = [num(), num()]; sub.segs.push({ t: "C", p: [a, b, e] }); cur = e; ctl = b }
    else if (cmd === "S") { const a: Pt = prev === "C" || prev === "S" ? [2 * cur[0] - ctl[0], 2 * cur[1] - ctl[1]] : cur, b: Pt = [num(), num()], e: Pt = [num(), num()]; sub.segs.push({ t: "C", p: [a, b, e] }); cur = e; ctl = b }
    else if (cmd === "A") { const rx = num(), ry = num(); num(); const la = num(), sw = num(), e: Pt = [num(), num()]; sub.segs.push(...arcToC(cur, rx, ry, la, sw, e)); cur = e }
    else if (cmd === "Z") { if (cur[0] !== sub.start[0] || cur[1] !== sub.start[1]) sub.segs.push({ t: "L", p: [sub.start] }); sub.closed = true; cur = sub.start; cmd = "" }
    prev = cmd
  }
  return subs
}

const at = (from: Pt, g: Seg, t: number): Pt => {
  if (g.t === "L") return [from[0] + (g.p[0]![0] - from[0]) * t, from[1] + (g.p[0]![1] - from[1]) * t]
  const u = 1 - t, [a, b, c] = g.p as [Pt, Pt, Pt]
  return [u ** 3 * from[0] + 3 * u * u * t * a[0] + 3 * u * t * t * b[0] + t ** 3 * c[0], u ** 3 * from[1] + 3 * u * u * t * a[1] + 3 * u * t * t * b[1] + t ** 3 * c[1]]
}
const sub1 = (from: Pt, g: Seg, t0: number, t1: number): Seg => {
  if (g.t === "L") return { t: "L", p: [at(from, g, t1)] }
  // restrict a cubic to [t0, t1] by two de Casteljau splits
  const split = (p: Pt[], t: number): [Pt[], Pt[]] => {
    const l = (a: Pt, b: Pt): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    const q = [l(p[0]!, p[1]!), l(p[1]!, p[2]!), l(p[2]!, p[3]!)] as Pt[], r = [l(q[0]!, q[1]!), l(q[1]!, q[2]!)] as Pt[], s = l(r[0]!, r[1]!)
    return [[p[0]!, q[0]!, r[0]!, s], [s, r[1]!, q[2]!, p[3]!]]
  }
  let p: Pt[] = [from, ...g.p]
  if (t0 > 0) p = split(p, t0)[1]
  if (t1 < 1) p = split(p, (t1 - t0) / (1 - t0))[0]
  return { t: "C", p: [p[1]!, p[2]!, p[3]!] }
}
const dLine = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** the pieces of `sub` that stay at least R from the segment a-b (a piece never starts or ends inside the cut) */
export function cutSub(sub: Sub, a: Pt, b: Pt, R: number): Sub[] {
  const froms: Pt[] = [sub.start, ...sub.segs.slice(0, -1).map((g) => g.p[g.p.length - 1]!)]
  const inside = (i: number, t: number) => dLine(at(froms[i]!, sub.segs[i]!, t), a, b) < R
  const bis = (i: number, lo: number, hi: number) => { const il = inside(i, lo); for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (inside(i, m) === il) lo = m; else hi = m } return (lo + hi) / 2 }
  // events along the path: [segment index, t, entering|leaving]
  const ev: { i: number; t: number; enter: boolean }[] = []
  const N = 96
  for (let i = 0; i < sub.segs.length; i++) for (let k = 1; k <= N; k++) {
    const ia = inside(i, (k - 1) / N), ib = inside(i, k / N)
    if (ia !== ib) ev.push({ i, t: bis(i, (k - 1) / N, k / N), enter: ib })
  }
  if (!ev.length) return [sub]
  const startInside = inside(0, 0)
  // build pieces: walk the path, copying outside stretches
  const pieces: Sub[] = []
  let curPiece: Sub | null = startInside ? null : { start: sub.start, segs: [], closed: false }
  let pos = { i: 0, t: 0 }
  const copy = (to: { i: number; t: number }) => {
    if (!curPiece) return
    for (let i = pos.i; i <= to.i; i++) {
      const t0 = i === pos.i ? pos.t : 0, t1 = i === to.i ? to.t : 1
      if (t1 > t0 + 1e-9) curPiece.segs.push(sub1(froms[i]!, sub.segs[i]!, t0, t1))
    }
  }
  for (const e of ev) {
    copy(e)
    pos = { i: e.i, t: e.t }
    if (e.enter) { if (curPiece?.segs.length) pieces.push(curPiece); curPiece = null }
    else curPiece = { start: at(froms[e.i]!, sub.segs[e.i]!, e.t), segs: [], closed: false }
  }
  copy({ i: sub.segs.length - 1, t: 1 })
  if (curPiece?.segs.length) {
    // a closed path that starts outside: the last piece continues into the first
    if (sub.closed && !startInside && pieces.length && ev[0]!.enter) { const first = pieces.shift()!; curPiece.segs.push(...first.segs); pieces.push(curPiece) }
    else pieces.push(curPiece)
  }
  return pieces
}

export const emitSubs = (subs: Sub[]): string => subs.map((s) => {
  let o = `M${f(s.start[0])} ${f(s.start[1])}`, cur = s.start
  for (const g of s.segs) {
    const e = g.p[g.p.length - 1]!
    o += g.t === "L" ? (e[1] === cur[1] ? `H${f(e[0])}` : e[0] === cur[0] ? `V${f(e[1])}` : `L${f(e[0])} ${f(e[1])}`) : `C${g.p.map((q) => `${f(q[0])} ${f(q[1])}`).join(" ")}`
    cur = e
  }
  return o + (s.closed ? "Z" : "")
}).join("")
