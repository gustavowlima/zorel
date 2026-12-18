// Alignment guides of a move or resize in progress: 1 screen px lines in the guide colour, a small cross at each end of an
// edge/centre line and a bar at each end of an equal-gap segment. Overlay layer only; the weight is constant on screen.
import type { Guide } from "@zorel/board-core"
import type { Ctx } from "./draw-base"
import type { Palette } from "./palette"
import type { Viewport } from "./viewport"

const TICK = 3.5 // screen px, half-size of an end mark

/** A board coordinate moved to the middle of its screen pixel, so a 1 px line is crisp. */
const crisp = (w: number, zoom: number, pan: number): number => (Math.floor(w * zoom + pan) + 0.5 - pan) / zoom

export const drawGuides = (ctx: Ctx, guides: readonly Guide[], v: Viewport, p: Palette): void => {
  if (!guides.length) return
  const px = 1 / v.zoom, t = TICK * px
  ctx.strokeStyle = p.guide
  ctx.lineWidth = px
  ctx.lineCap = "butt"
  ctx.beginPath()
  for (const g of guides) {
    const vertical = g.axis === "x"
    const at = vertical ? crisp(g.at, v.zoom, v.panX) : crisp(g.at, v.zoom, v.panY)
    const pt = (along: number) => (vertical ? [at, along] as const : [along, at] as const)
    const [x0, y0] = pt(g.from), [x1, y1] = pt(g.to)
    ctx.moveTo(x0, y0); ctx.lineTo(x1, y1)
    for (const [x, y] of [[x0, y0], [x1, y1]] as const) {
      if (g.kind === "gap") { if (vertical) { ctx.moveTo(x - t, y); ctx.lineTo(x + t, y) } else { ctx.moveTo(x, y - t); ctx.lineTo(x, y + t) } }
      else { ctx.moveTo(x - t, y - t); ctx.lineTo(x + t, y + t); ctx.moveTo(x - t, y + t); ctx.lineTo(x + t, y - t) }
    }
  }
  ctx.stroke()
}
