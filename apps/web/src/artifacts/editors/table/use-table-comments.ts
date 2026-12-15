// The table editor's side of the comments (spec 044): what the rows draw (markers, from the host's threads), the handle the panel
// and the Mod+Alt+M shortcut use (selection, go to a thread, reading order), and the orphans it reports. The host is the shell's
// provider; an editor mounted alone has none and comments stay off.
import { visibleRecords } from "@zorel/table-core"
import type { TableRecord } from "@zorel/table-core"
import type { Thread } from "@zorel/client"
import { useEffect, useMemo, useRef } from "react"
import type { CommentHandle } from "../../comments/anchor-ui"
import { useCommentsHost } from "../../comments/use-comments"
import { anchorOf, goneOf, marksOf, NO_MARKS, rankOf, type Marks } from "./comment-anchors"
import type { Grid } from "./use-grid"
import type { TableModel } from "./use-table"

/** What a row needs to draw and start comments. */
export interface RowComments {
  readonly marks: Marks
  /** The thread highlighted in the panel: its marker is stronger. */
  readonly active: string | null
  /** The person may start a comment here (comment level or edit; apart from `readOnly`). */
  readonly canComment: boolean
  open(thread: string): void
  /** Start a comment on a record, or on one of its cells. */
  start(record: string, field?: string): void
}

/** The thread's record exists but the view's filter does not show it. */
const filteredOut = (t: TableModel, { anchor }: Thread): boolean =>
  anchor.kind === "table" && t.table.records.some((r) => r.id === anchor.record) && !visibleRecords(t.table, t.view).some((r) => r.id === anchor.record)

export function useTableComments(model: TableModel, rows: readonly TableRecord[], grid: Grid, clearSearch: () => void): RowComments | null {
  const host = useCommentsHost()
  const all = host?.snapshot.all
  const marks = useMemo(() => (all ? marksOf(all) : NO_MARKS), [all])
  const canComment = !!host?.canComment && host.canAnchor
  const latest = useRef({ model, rows, grid, clearSearch })
  latest.current = { model, rows, grid, clearSearch }
  const hostRef = useRef(host)
  hostRef.current = host

  const anchorAt = (record: string, field?: string) => {
    const { model: t } = latest.current
    const r = t.table.records.find((x) => x.id === record)
    return r ? anchorOf(t.table.fields, r, field ? t.table.fields.find((f) => f.id === field) : undefined) : null
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: the host object is recreated each render; only its register and editor functions should re-register the handle
  useEffect(() => {
    if (!host) return
    const handle: CommentHandle = {
      selection: () => {
        const sel = latest.current.grid.sel
        return sel ? anchorAt(sel.record, sel.field) : null
      },
      hidden: (thread) => {
        const { model: t } = latest.current
        if (!filteredOut(t, thread)) return undefined
        return { reveal: !t.readOnly && t.view.filter.length ? () => t.actions.clearFilter() : undefined }
      },
      locate: (thread) => {
        const a = thread.anchor
        const { model: t, grid: g } = latest.current
        // A record the view hides (a filter) cannot be shown (`hidden` tells the panel); one the search hides can: the search is cleared.
        if (a.kind !== "table" || !visibleRecords(t.table, t.view).some((r) => r.id === a.record)) return false
        // A cell of a column the view hides goes to the record's first shown cell.
        const field = a.field && t.fields.some((f) => f.id === a.field) ? a.field : t.fields[0]?.id
        if (!field) return false
        latest.current.clearSearch()
        g.locate({ record: a.record, field })
        return true
      },
      rank: (anchor) => rankOf(anchor, latest.current.rows, latest.current.model.fields),
      focus: () => document.querySelector<HTMLElement>(".tbl-scroll")?.focus({ preventScroll: true })
    }
    host.register(handle)
    return () => {
      if (host.editor() === handle) host.register(null)
    }
  }, [host?.register, host?.editor])

  // The view's filter changed: the panel's "hidden by the filter" notes follow.
  const filterKey = model.view.filter.length
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh only when the filter size changes; the host is read through a ref
  useEffect(() => {
    if (all?.length) hostRef.current?.refresh()
  }, [filterKey])

  // Which threads lost their record or field: the editor reports the set, the host tells the engine once per change. The table is
  // loaded here (the editor mounts after the room handed it over), so an empty read never orphans anything.
  const gone = useMemo(() => (all ? goneOf(all, model.table) : null), [all, model.table])
  useEffect(() => {
    if (gone) hostRef.current?.orphans(gone)
  }, [gone])

  // biome-ignore lint/correctness/useExhaustiveDependencies: memoised on the host, the marks and the permission; the open and start callbacks read the latest model through a ref
  return useMemo<RowComments | null>(
    () => (host ? { marks, active: host.active, canComment, open: (id) => host.openThread(id), start: (record, field) => { const a = anchorAt(record, field); if (a) host.startDraft(a) } } : null),
    [host, marks, canComment]
  )
}
