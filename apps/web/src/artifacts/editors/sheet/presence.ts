// Who else is in the sheet, and where: this editor puts its cell and selection in the room's awareness (by row and column
// ids, so an insert above does not move anyone) and turns the others' into rectangles to draw. An agent shows the range it
// is writing in `working.target` ("Sheet1!B2:D40", A1 text), which is also a rectangle.
import { findTab, parseA1Range } from "@zorel/sheet-core"
import { useEffect, useMemo, useState } from "react"
import type { LiveRoom, Presence } from "../../shell/types"
import type { Rect } from "./model"
import type { Sheet } from "./use-sheet"

export interface Remote {
  readonly key: string
  readonly name: string
  readonly hue: number
  readonly kind: "person" | "agent"
  readonly rect: Rect
  /** An agent writing here (the range gets a wash as well as a flag). */
  readonly working: boolean
}

interface CellRef { readonly row: string; readonly col: string }
interface Where { readonly tab: string; readonly from: CellRef; readonly to: CellRef }

const isWhere = (v: unknown): v is Where => typeof v === "object" && v !== null && "tab" in v && "from" in v && "to" in v

/** Puts the local cursor in the awareness while the editor is open; removes it on the way out. */
export function usePublishPresence(room: LiveRoom | null, sheet: Sheet | null) {
  const { tab, rect } = sheet ?? {}
  useEffect(() => {
    if (!room || !tab || !rect) return
    const mine = room.awareness.states().get(room.doc.clientID)
    if (!mine) return // the shell sets the identity when it joins; without one there is nothing to show
    const [from, to] = [{ row: tab.rows[rect.r1], col: tab.cols[rect.c1] }, { row: tab.rows[rect.r2], col: tab.cols[rect.c2] }]
    if (!from.row || !from.col || !to.row || !to.col) return
    room.awareness.setLocal({ ...mine, cursor: { tab: tab.id, from, to: from }, selection: { tab: tab.id, from, to } })
  }, [room, tab, rect?.r1, rect?.c1, rect?.r2, rect?.c2]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      const mine = room?.awareness.states().get(room.doc.clientID)
      if (room && mine) {
        const { cursor: _cursor, selection: _selection, ...rest } = mine
        room.awareness.setLocal(rest as Presence)
      }
    },
    [room]
  )
}

const rectOfWhere = (tab: NonNullable<Sheet["tab"]>, w: Where): Rect | null => {
  const [r1, r2] = [tab.rows.indexOf(w.from.row), tab.rows.indexOf(w.to.row)]
  const [c1, c2] = [tab.cols.indexOf(w.from.col), tab.cols.indexOf(w.to.col)]
  return Math.min(r1, r2, c1, c2) < 0 ? null : { r1: Math.min(r1, r2), r2: Math.max(r1, r2), c1: Math.min(c1, c2), c2: Math.max(c1, c2) }
}

/** The others' cursors and agent work on the active tab. */
export function useRemote(room: LiveRoom | null, sheet: Sheet | null): Remote[] {
  const [tick, setTick] = useState(0)
  useEffect(() => room?.awareness.onChange(() => setTick((n) => n + 1)), [room])
  const tab = sheet?.tab
  const revision = sheet?.model.revision
  return useMemo(() => {
    if (!room || !tab || !sheet) return []
    const out: Remote[] = []
    for (const [id, p] of room.awareness.states()) {
      if (id === room.doc.clientID) continue
      const base = { name: p.name, hue: p.hue, kind: p.kind }
      let target: Rect | null = null
      if (p.working?.target) {
        try {
          const a = parseA1Range(p.working.target)
          if (a.tab === undefined || findTab(sheet.model.wb, a.tab)?.id === tab.id) target = { r1: a.r1, c1: a.c1, r2: Math.min(a.r2, tab.rows.length - 1), c2: Math.min(a.c2, tab.cols.length - 1) }
        } catch {
          // a target that is not A1 text (another kind's) is not ours to draw
        }
      }
      if (target) out.push({ ...base, key: `${id}-work`, rect: target, working: true })
      else if (isWhere(p.selection) && p.selection.tab === tab.id) {
        const rect = rectOfWhere(tab, p.selection)
        if (rect) out.push({ ...base, key: String(id), rect, working: false })
      }
    }
    return out
  }, [room, tab, sheet, tick, revision])
}
