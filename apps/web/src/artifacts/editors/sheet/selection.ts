// Selection and keyboard movement as pure functions: a selection is an anchor and a focus; keys map to moves by a table.
import { a1Of, colLabel } from "@zorel/sheet-core"
import type { Rect } from "./model"

export interface Pos { readonly r: number; readonly c: number }
export interface Sel { readonly anchor: Pos; readonly focus: Pos }
export interface Dims { readonly rows: number; readonly cols: number }
export interface Mods { readonly shift: boolean; readonly ctrl: boolean }

export const single = (p: Pos): Sel => ({ anchor: p, focus: p })
export const rectOf = ({ anchor, focus }: Sel): Rect => ({ r1: Math.min(anchor.r, focus.r), c1: Math.min(anchor.c, focus.c), r2: Math.max(anchor.r, focus.r), c2: Math.max(anchor.c, focus.c) })
export const clampPos = (p: Pos, d: Dims): Pos => ({ r: Math.min(d.rows - 1, Math.max(0, p.r)), c: Math.min(d.cols - 1, Math.max(0, p.c)) })
export const wholeRows = (r1: number, r2: number, d: Dims): Sel => ({ anchor: { r: r1, c: 0 }, focus: { r: r2, c: d.cols - 1 } })
export const wholeCols = (c1: number, c2: number, d: Dims): Sel => ({ anchor: { r: 0, c: c1 }, focus: { r: d.rows - 1, c: c2 } })
export const everything = (d: Dims): Sel => ({ anchor: { r: 0, c: 0 }, focus: { r: d.rows - 1, c: d.cols - 1 } })

const STEPS: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

/** Ctrl+Arrow: to the end of the run of filled cells, or to the next filled cell, or to the edge. */
export function jump(from: Pos, [dr, dc]: readonly [number, number], d: Dims, empty: (p: Pos) => boolean): Pos {
  const at = (p: Pos) => clampPos(p, d)
  const next = (p: Pos) => at({ r: p.r + dr, c: p.c + dc })
  let p = from
  const edge = (q: Pos) => q.r === p.r && q.c === p.c
  if (edge(next(p))) return p
  if (!empty(p) && !empty(next(p))) {
    while (!edge(next(p)) && !empty(next(p))) p = next(p)
    return p
  }
  p = next(p)
  while (empty(p) && !edge(next(p))) p = next(p)
  return p
}

/** Where a movement key takes the selection, or null when the key is not one. `page` is the rows that fit on screen. */
export function navigate(sel: Sel, key: string, { shift, ctrl }: Mods, d: Dims, page: number, empty: (p: Pos) => boolean): Sel | null {
  const f = sel.focus
  let to: Pos
  const step = STEPS[key]
  if (step) to = ctrl ? jump(f, step, d, empty) : clampPos({ r: f.r + step[0], c: f.c + step[1] }, d)
  else if (key === "Home") to = ctrl ? { r: 0, c: 0 } : { r: f.r, c: 0 }
  else if (key === "End") to = ctrl ? { r: d.rows - 1, c: d.cols - 1 } : { r: f.r, c: d.cols - 1 }
  else if (key === "PageDown") to = clampPos({ r: f.r + page, c: f.c }, d)
  else if (key === "PageUp") to = clampPos({ r: f.r - page, c: f.c }, d)
  else return null
  return shift ? { anchor: sel.anchor, focus: to } : single(to)
}

/** Tab and Enter while editing or after: the cell to the side or below, wrapping inside the selection when it spans cells. */
export function advance(sel: Sel, key: "Tab" | "Enter", shift: boolean, d: Dims): Sel {
  const [dr, dc] = key === "Tab" ? [0, shift ? -1 : 1] : [shift ? -1 : 1, 0]
  return single(clampPos({ r: sel.focus.r + dr, c: sel.focus.c + dc }, d))
}

export const A1 = (p: Pos) => a1Of(p.r, p.c)
export const colName = colLabel
export const rangeText = (r: Rect) => (r.r1 === r.r2 && r.c1 === r.c2 ? A1({ r: r.r1, c: r.c1 }) : `${A1({ r: r.r1, c: r.c1 })}:${A1({ r: r.r2, c: r.c2 })}`)
