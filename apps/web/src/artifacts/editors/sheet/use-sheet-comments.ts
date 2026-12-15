// The sheet editor's side of the comments (spec 044, comments.md): the handle the panel and the shell use (selection, locate, order,
// where a cell is now), the markers the grid draws, the threads whose row, column or tab is gone, and the scroll that follows a "go to".
import type { Thread } from "@zorel/client"
import { type RefObject, useEffect, useMemo, useRef } from "react"
import type { CommentHandle } from "../../comments/anchor-ui"
import type { CommentsHost } from "../../comments/use-comments"
import { anchorOf, goneThreads, labelOf, type Marker, markersOf, placeOf, rankOf } from "./comment-anchors"
import type { Pos } from "./selection"
import type { Sheet } from "./use-sheet"

/** What the grid lets the comments ask of it: bring a cell into view, give the keyboard back. */
export interface GridApi {
  reveal(p: Pos): void
  focus(): void
}

const NONE: readonly Thread[] = []

export function useSheetComments(sheet: Sheet | null, host: CommentsHost | null, grid: RefObject<GridApi | null>): readonly Marker[] {
  const latest = useRef(sheet)
  latest.current = sheet
  const pending = useRef<Pos | null>(null)
  const threads = host?.snapshot.all ?? NONE
  const live = !!sheet && !!host && !host.frozen // an old version on screen is not the content the threads point at
  const revision = sheet?.model.revision

  const handle = useMemo<CommentHandle>(
    () => ({
      selection: () => {
        const s = latest.current
        return s ? anchorOf(s.tab, s.rect, s.model.view(s.tab, s.rect.r1, s.rect.c1)?.text ?? "") : null
      },
      locate: (thread) => {
        const s = latest.current
        const place = s && placeOf(s.model.wb, thread.anchor)
        if (!s || !place) return false
        pending.current = { r: place.r1, c: place.c1 }
        if (place.tab !== s.tab.id) s.selectTab(place.tab)
        s.select({ anchor: { r: place.r1, c: place.c1 }, focus: { r: place.r2, c: place.c2 } })
        return true
      },
      rank: (anchor) => (latest.current ? rankOf(latest.current.model.wb, anchor) : undefined),
      place: (anchor) => (latest.current ? labelOf(latest.current.model.wb, anchor) : undefined),
      focus: () => grid.current?.focus()
    }),
    [grid]
  )

  // biome-ignore lint/correctness/useExhaustiveDependencies: the host object is recreated each render; only its register function and the live flag should re-register the handle
  useEffect(() => {
    if (!host || !live) return
    host.register(handle)
    return () => {
      if (host.editor() === handle) host.register(null)
    }
  }, [host?.register, live, handle])

  // The threads whose target is gone (the host tells the engine once per change, and only an editor may).
  // biome-ignore lint/correctness/useExhaustiveDependencies: orphans are recomputed when the workbook revision or the threads change; host and sheet are read fresh and must not retrigger it
  useEffect(() => {
    if (sheet && live) host?.orphans(goneThreads(threads, sheet.model.wb))
  }, [threads, revision, live])

  // A row was inserted or a sort moved a cell: the labels in the panel ("B4") follow.
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision stands for the workbook content the labels read; sheet changes identity on every edit and would recompute needlessly
  const where = useMemo(() => (sheet && threads.length ? threads.map((t) => labelOf(sheet.model.wb, t.anchor) ?? "").join("|") : ""), [threads, revision, sheet?.tab.id])
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh only when the joined label text changes; host is recreated each render
  useEffect(() => {
    if (live && where) host?.refresh()
  }, [where])

  // After "go to": the selection is on the thread's cell (maybe on another tab now); scroll to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the effect fires on a new selection or tab, which its body does not read; it only consumes the pending jump
  useEffect(() => {
    const at = pending.current
    if (!at) return
    pending.current = null
    grid.current?.reveal(at)
  }, [sheet?.sel, sheet?.tab.id, grid])

  const showResolved = host?.snapshot.filter !== "open"
  const active = host?.active ?? null
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision stands for the workbook content the markers read; sheet changes identity on every edit and would recompute needlessly
  return useMemo(() => (sheet && live ? markersOf(threads, sheet.model.wb, sheet.tab.id, showResolved, active) : []), [threads, revision, sheet?.tab.id, live, showResolved, active])
}
