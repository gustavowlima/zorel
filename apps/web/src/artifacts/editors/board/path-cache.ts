// Path commands (board-core `PathCmd`) onto a 2D context. The shape table is the one geometry for canvas and SVG; this file
// turns it into canvas calls and remembers the commands per (kind, w, h, r) so a frame does not rebuild them.
// A plain command replay, not `Path2D`: it works on any 2D context (the recording one of the tests included).
import { type PathCmd, type ShapeKind, SHAPES } from "@zorel/board-core"

type Pen = Pick<CanvasRenderingContext2D, "beginPath" | "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "closePath">

/** Starts a new path and replays `cmds` shifted by (dx, dy). */
export const trace = (ctx: Pen, cmds: ReadonlyArray<PathCmd>, dx = 0, dy = 0): void => {
  ctx.beginPath()
  for (const c of cmds) {
    if (c[0] === "M") ctx.moveTo(c[1] + dx, c[2] + dy)
    else if (c[0] === "L") ctx.lineTo(c[1] + dx, c[2] + dy)
    else if (c[0] === "Q") ctx.quadraticCurveTo(c[1] + dx, c[2] + dy, c[3] + dx, c[4] + dy)
    else if (c[0] === "C") ctx.bezierCurveTo(c[1] + dx, c[2] + dy, c[3] + dx, c[4] + dy, c[5] + dx, c[6] + dy)
    else if (c[0] === "A") ctx.lineTo(c[6] + dx, c[7] + dy) // no table shape uses an arc; a chord keeps a future one visible
    else ctx.closePath()
  }
}

const MAX_ENTRIES = 512
const cache = new Map<string, PathCmd[]>()

/** The outline of a shape in local coordinates, cached. */
export const shapePath = (kind: ShapeKind, w: number, h: number, r: number): PathCmd[] => {
  const key = `${kind}|${w}|${h}|${r}`
  const hit = cache.get(key)
  if (hit) return hit
  const cmds = SHAPES[kind].path(w, h, r)
  if (cache.size >= MAX_ENTRIES) cache.clear()
  cache.set(key, cmds)
  return cmds
}
