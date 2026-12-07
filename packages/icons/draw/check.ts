// Checker for a finished drawing (reads the SVG text, not the sources): grid, live area, gaps. Used by the tests and by `bun run draw`.
// Rules (ICONS.md): stroke 1.5, centre lines of straight edges and circle extremes on .25 / .75 (edges on device pixels at 2x),
// live area, at least 1 px between strokes (centre distance >= 2.5), no stroke crossing another except a plain cross of two straight lines.
import { SPECS, STROKE, type DrawSize } from "./pipeline.ts"

type Pt = [number, number]
type El = { id: string; kind: "path" | "circle"; closed: boolean; pts: Pt[]; ends: Pt[]; straight: boolean }
const W = STROKE
const f = (n: number) => +n.toFixed(2)
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])

const lerpPts = (a: Pt, b: Pt, step: number): Pt[] => {
  const n = Math.max(1, Math.ceil(dist(a, b) / step)), o: Pt[] = []
  for (let i = 1; i <= n; i++) o.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n])
  return o
}
const bez = (p: Pt[], step: number): Pt[] => {
  const len = p.slice(1).reduce((s, q, i) => s + dist(p[i]!, q), 0), n = Math.max(4, Math.ceil(len / step)), o: Pt[] = []
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t
    if (p.length === 3) o.push([u * u * p[0]![0] + 2 * u * t * p[1]![0] + t * t * p[2]![0], u * u * p[0]![1] + 2 * u * t * p[1]![1] + t * t * p[2]![1]])
    else o.push([u ** 3 * p[0]![0] + 3 * u * u * t * p[1]![0] + 3 * u * t * t * p[2]![0] + t ** 3 * p[3]![0], u ** 3 * p[0]![1] + 3 * u * u * t * p[1]![1] + 3 * u * t * t * p[2]![1] + t ** 3 * p[3]![1]])
  }
  return o
}
const arc = (a: Pt, rx: number, ry: number, large: number, sweep: number, b: Pt, step: number): Pt[] => {
  if (rx === 0 || ry === 0) return lerpPts(a, b, step)
  const dx2 = (a[0] - b[0]) / 2, dy2 = (a[1] - b[1]) / 2
  let lam = (dx2 * dx2) / (rx * rx) + (dy2 * dy2) / (ry * ry)
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam) }
  const sq = Math.max(0, (rx * rx * ry * ry - rx * rx * dy2 * dy2 - ry * ry * dx2 * dx2) / (rx * rx * dy2 * dy2 + ry * ry * dx2 * dx2))
  const co = (large === sweep ? -1 : 1) * Math.sqrt(sq)
  const cxp = (co * rx * dy2) / ry, cyp = (-co * ry * dx2) / rx
  const cx = cxp + (a[0] + b[0]) / 2, cy = cyp + (a[1] + b[1]) / 2
  const a1 = Math.atan2((dy2 - cyp) / ry, (dx2 - cxp) / rx)
  let da = Math.atan2((-dy2 - cyp) / ry, (-dx2 - cxp) / rx) - a1
  if (sweep && da < 0) da += 2 * Math.PI
  if (!sweep && da > 0) da -= 2 * Math.PI
  const n = Math.max(6, Math.ceil((Math.abs(da) * Math.max(rx, ry)) / step)), o: Pt[] = []
  for (let i = 1; i <= n; i++) { const t = a1 + (da * i) / n; o.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]) }
  o[o.length - 1] = b
  return o
}

/** reads the <path> and <circle> elements of a drawing into sampled subpaths */
export function readSvg(svg: string, step = 0.05): El[] {
  const els: El[] = []
  let pi = 0
  for (const m of svg.matchAll(/<(path|circle)\s([^>]*?)\/>/g)) {
    const attrs = Object.fromEntries([...m[2]!.matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1]!, a[2]!]))
    if (m[1] === "circle") {
      const cx = +attrs.cx!, cy = +attrs.cy!, r = +attrs.r!, n = Math.ceil((2 * Math.PI * r) / step), pts: Pt[] = []
      for (let i = 0; i <= n; i++) pts.push([cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI)])
      els.push({ id: `circle@${cx},${cy}`, kind: "circle", closed: true, pts, ends: [], straight: false })
      continue
    }
    const tok = attrs.d!.match(/[MLHVQCSTAZ]|-?\d*\.?\d+/g)!
    let i = 0, cur: Pt = [0, 0], start: Pt = [0, 0], sub: El | null = null, prevCtl: Pt | null = null, prevCmd = ""
    const num = () => +tok[i++]!
    const push = (pts: Pt[]) => { sub!.pts.push(...pts); cur = pts[pts.length - 1]! }
    let cmd = ""
    while (i < tok.length) {
      if (/[A-Z]/.test(tok[i]!)) cmd = tok[i++]!
      if (cmd === "M") {
        cur = [num(), num()]; start = cur
        sub = { id: `path${pi}.${els.filter((e) => e.id.startsWith(`path${pi}.`)).length}`, kind: "path", closed: false, pts: [cur], ends: [], straight: true }
        els.push(sub); cmd = "L"
      } else if (cmd === "L") { push(lerpPts(cur, [num(), num()], step)) }
      else if (cmd === "H") { push(lerpPts(cur, [num(), cur[1]], step)) }
      else if (cmd === "V") { push(lerpPts(cur, [cur[0], num()], step)) }
      else if (cmd === "Q") { const c1: Pt = [num(), num()], e: Pt = [num(), num()]; push(bez([cur, c1, e], step)); sub!.straight = false; prevCtl = c1 }
      else if (cmd === "T") { const c1: Pt = prevCmd === "Q" || prevCmd === "T" ? [2 * cur[0] - prevCtl![0], 2 * cur[1] - prevCtl![1]] : cur; const e: Pt = [num(), num()]; push(bez([cur, c1, e], step)); sub!.straight = false; prevCtl = c1 }
      else if (cmd === "C") { const c1: Pt = [num(), num()], c2: Pt = [num(), num()], e: Pt = [num(), num()]; push(bez([cur, c1, c2, e], step)); sub!.straight = false; prevCtl = c2 }
      else if (cmd === "S") { const c1: Pt = prevCmd === "C" || prevCmd === "S" ? [2 * cur[0] - prevCtl![0], 2 * cur[1] - prevCtl![1]] : cur; const c2: Pt = [num(), num()], e: Pt = [num(), num()]; push(bez([cur, c1, c2, e], step)); sub!.straight = false; prevCtl = c2 }
      else if (cmd === "A") { const rx = num(), ry = num(); num(); const la = num(), sw = num(), e: Pt = [num(), num()]; push(arc(cur, rx, ry, la, sw, e, step)); sub!.straight = false }
      else if (cmd === "Z") { push(lerpPts(cur, start, step)); sub!.closed = true; cmd = "" }
      prevCmd = cmd
    }
    pi++
  }
  for (const e of els) if (e.kind === "path" && !e.closed) e.ends = [e.pts[0]!, e.pts[e.pts.length - 1]!]
  return els
}

function dseg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1e-12
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2))
  return dist(p, [a[0] + t * dx, a[1] + t * dy])
}
const dcurve = (p: Pt, pts: Pt[], bounds?: number) => {
  let m = 1e9
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!, b = pts[i + 1]!
    if (bounds !== undefined && Math.min(a[0], b[0]) - bounds > p[0] + 0 && 0) continue
    m = Math.min(m, dseg(p, a, b))
  }
  return m
}
const crossAt = (a: Pt[], b: Pt[]): boolean => {
  // two straight 2-point... any pair of sampled segments of straight subpaths that intersect in their interiors
  const p1 = a[0]!, p2 = a[a.length - 1]!, p3 = b[0]!, p4 = b[b.length - 1]!
  const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0])
  if (Math.abs(d) < 1e-9) return false
  const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d
  const u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d
  return t > 0.02 && t < 0.98 && u > 0.02 && u < 0.98
}

/** axis extremes of a sampled curve: plateaus (straight edges), sharp tips and circle extremes are graded; smooth apexes of curves are not */
function extremes(pts: Pt[], circle: boolean): number[] {
  if (circle) return [0, 1].flatMap((ax) => [Math.min(...pts.map((p) => p[ax]!)), Math.max(...pts.map((p) => p[ax]!))])
  const out: number[] = []
  for (const ax of [0, 1]) {
    const runs: { v: number; n: number; at: number }[] = []
    pts.forEach((p, k) => { const v = p[ax]!, last = runs[runs.length - 1]; if (last && Math.abs(last.v - v) < 1e-6) last.n++; else runs.push({ v, n: 1, at: k }) })
    runs.forEach((r, i) => {
      const pv = runs[i - 1]?.v, nv = runs[i + 1]?.v
      if (pv === undefined || nv === undefined) { if (r.n > 3) out.push(r.v); return }
      if (!((r.v < pv && r.v < nv) || (r.v > pv && r.v > nv))) return
      const mid = r.at + Math.floor(r.n / 2), a = pts[Math.max(0, mid - 3)]!, b = pts[mid]!, c = pts[Math.min(pts.length - 1, mid + 3)]!
      const ang = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]))
      if (!(r.n <= 3 && Math.min(ang, 2 * Math.PI - ang) < 0.44)) out.push(r.v)
    })
  }
  return out
}

export type CheckOpts = {
  /** minimum clear gap between strokes (default 1) */
  gapMin?: number
  /** element ids to leave out of the live-area check (documented exceptions) */
  allowLive?: string[]
}
export type CheckResult = { ok: boolean; issues: string[]; notes: string[]; minGap: number | null }

export function checkSvg(svg: string, size: DrawSize, opts: CheckOpts = {}): CheckResult {
  const sp = SPECS[size]
  // live area of the stroke centre lines: the box edges 4.5/3.75/2.25 snapped inward, tips and circles one grid step further
  const lo = Math.ceil((sp.m0 - 0.25) / 0.5 - 1e-9) * 0.5 + 0.25 - 0.5, hi = Math.floor((sp.m1 - 0.25) / 0.5 + 1e-9) * 0.5 + 0.25 + 0.5
  const els = readSvg(svg), issues: string[] = [], notes: string[] = []
  for (const e of els) {
    for (const v of extremes(e.pts, e.kind === "circle")) {
      const m = ((v - 0.25) / 0.5) % 1
      // the canvas centre is allowed: the axis of a symmetric shape
      if (Math.abs(v - size / 2) < 0.03) continue
      if (Math.min(Math.abs(m), Math.abs(m - 1)) > 0.03) { issues.push(`grid: ${e.id} edge ${f(v)} is off the .25/.75 grid`); break }
    }
    const xs = e.pts.map((p) => p[0]), ys = e.pts.map((p) => p[1]), all = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    if (all.some((v) => v < lo - 0.03 || v > hi + 0.03)) (opts.allowLive?.includes(e.id) ? notes : issues).push(`live: ${e.id} bbox ${all.map(f)} outside ${f(lo)}..${f(hi)}`)
  }
  // joins: an end of A on the centre line of B (the owner's junction: a line stops on a ring, an arrowhead on its stem)
  const joins: { a: number; b: number; pt: Pt }[] = []
  els.forEach((A, i) => els.forEach((B, j) => { if (i === j) return; for (const e of A.ends) if (dcurve(e, B.pts) < 0.9) joins.push({ a: i, b: j, pt: e }) }))
  const hostOf = (i: number) => new Set(joins.filter((q) => q.a === i).map((q) => q.b))
  const gmin = opts.gapMin ?? 1
  let minGap = 1e9
  for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
    const A = els[i]!, B = els[j]!
    const jp = joins.filter((q) => (q.a === i && q.b === j) || (q.a === j && q.b === i)).map((q) => q.pt)
    if (!jp.length && A.straight && B.straight && A.kind === "path" && B.kind === "path" && crossAt(A.pts, B.pts)) { notes.push(`cross ${A.id}-${B.id}`); continue }
    const shared = [...hostOf(i)].some((h) => hostOf(j).has(h))
    const nearOwn = (p: Pt, E: number) => joins.some((q) => q.a === E && dist(q.pt, p) < 3.2)
    let m = 1e9, at: Pt | undefined
    for (let s = 0; s < A.pts.length; s += 2) {
      const p = A.pts[s]!
      if (jp.some((q) => dist(q, p) < 3.2) || (shared && nearOwn(p, i))) continue
      const d = dcurve(p, B.pts)
      if (d < m) { m = d; at = p }
    }
    const lim = jp.length ? W + 0.5 : shared ? W + 0.5 : W + gmin
    if (m < lim - 0.05) issues.push(`gap: ${A.id}/${B.id} centre distance ${f(m)} < ${lim} near ${at?.map(f)}`)
    else if (m < 1e8 && !jp.length && !shared) minGap = Math.min(minGap, m - W)
  }
  for (const e of els) {
    if (e.kind === "circle") continue
    const n = e.pts.length, L = (n - 1) * 0.05
    let worst = 1e9, at: Pt | undefined
    for (let a = 0; a < n; a += 3) for (let c = a + 1; c < n; c += 3) {
      const sep = (c - a) * 0.05, ss = e.closed ? Math.min(sep, L - sep) : sep
      if (ss <= 7) continue
      const d = dist(e.pts[a]!, e.pts[c]!)
      if (d < worst) { worst = d; at = e.pts[a] }
    }
    if (worst < W + gmin - 0.05) issues.push(`self: ${e.id} folds within ${f(worst)} (< ${W + gmin}) near ${at?.map(f)}`)
    else minGap = Math.min(minGap, worst - W)
  }
  return { ok: !issues.length, issues, notes, minGap: minGap > 1e8 ? null : f(minGap) }
}
