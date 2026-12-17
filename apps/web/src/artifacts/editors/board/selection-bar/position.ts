// Where the bar over a selection goes: centred above its box with a gap, flipped below when there is no room above, and kept
// inside the stage on both axes. Pure, in host pixels.
import type { Rect } from "@zorel/board-core"

export interface Placed { x: number; y: number; side: "above" | "below"; visible: boolean }

export const GAP = 34
export const MARGIN = 8

export const placeBar = (anchor: Rect, bar: { w: number; h: number }, stage: { w: number; h: number }, gap = GAP, margin = MARGIN): Placed => {
  const above = anchor.y - gap - bar.h
  const below = anchor.y + anchor.h + gap
  const fitsAbove = above >= margin
  const fitsBelow = below + bar.h <= stage.h - margin
  // Neither fits (a selection taller than the stage): stay above, clamped.
  const side = fitsAbove || !fitsBelow ? "above" : "below"
  const y = Math.min(Math.max(side === "above" ? above : below, margin), Math.max(margin, stage.h - margin - bar.h))
  const x = Math.min(Math.max(anchor.x + anchor.w / 2 - bar.w / 2, margin), Math.max(margin, stage.w - margin - bar.w))
  const visible = anchor.x + anchor.w > 0 && anchor.x < stage.w && anchor.y + anchor.h > 0 && anchor.y < stage.h
  return { x, y, side, visible }
}
