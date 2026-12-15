// The editor's state in one hook: the model over the room's doc, the active tab, the selection, the cell being edited,
// and the actions a key or a menu asks for. The grid, the formula bar and the tabs only draw this and call it.
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { locale } from "@zorel/i18n"
import { functionToLocal, LIMITS, type BorderKind, type Format, type Freeze, type Style, type StylePatch, type Tab } from "@zorel/sheet-core"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import { LOCAL } from "./live-doc"
import { formulaText, placeFunctions, type SigmaId } from "./functions"
import { m } from "./messages"
import { SheetModel, gridOf, type Rect } from "./model"
import { decimalsPatch, decimalsShown } from "./style-edits"
import { advance, clampPos, rectOf, single, rangeText, type Sel } from "./selection"
import { moveOnScreen, type RowMap } from "./row-map"
import { useSheetView, type ViewApi } from "./use-sheet-view"

export interface Editing {
  readonly draft: string
  readonly invalid: boolean
  /** Where the caret is: the cell itself or the formula bar. */
  readonly origin: "cell" | "bar"
}

export type Target =
  | { readonly kind: "cell" }
  | { readonly kind: "column"; readonly c: number }
  | { readonly kind: "row"; readonly r: number }
  | { readonly kind: "tab"; readonly id: string }

const EXCERPT_ROWS = 20
const EXCERPT_CHARS = 4000

export interface Sheet {
  readonly model: SheetModel
  readonly tab: Tab
  readonly sel: Sel
  readonly rect: Rect
  /** The person's filters and sort (a view of the rows, never written to the doc), and which rows it shows. */
  readonly view: ViewApi
  /** Which real rows the grid draws, in order; the identity when no view is on. */
  readonly rows: RowMap
  readonly editing: Editing | null
  readonly renaming: string | null
  readonly readOnly: boolean
  readonly error: string | null
  /** The person may comment (also on a grid that is read-only for them): "Comment" on the selection starts a thread there. */
  readonly canComment: boolean
  comment(): void
  /** The selection as the turn sees it (the chip of "Pedir ao agente"). */
  context(): SelectionContext | null
  select(sel: Sel): void
  selectTab(id: string): void
  startEdit(draft?: string, origin?: "cell" | "bar"): void
  setDraft(text: string): void
  /** Writes the draft; with a key, moves like Tab or Enter. False when the draft is a formula that does not parse. */
  commit(move?: { key: "Tab" | "Enter"; shift: boolean }): boolean
  cancel(): void
  clear(over?: Rect): void
  /** Repeat `source` over `target` (the fill handle, Ctrl+D, Ctrl+R); the target becomes the selection. */
  fill(source: Rect, target: Rect): void
  copy(cut?: boolean, over?: Rect): string
  paste(text: string, over?: Rect): void
  setFormat(format: Format): void
  /** The style of the active cell: what the dock shows pressed or current. */
  readonly style: Style
  /** A style change on the whole selection, one undo step; `borders` adds edges computed against the selection. */
  setStyle(patch: StylePatch, borders?: BorderKind): void
  clearStyle(): void
  /** One more or one fewer decimal on the selection, from what the active cell shows now. */
  decimals(delta: 1 | -1): void
  /** The Σ tool: the function over the selection (or over the numbers next to a single cell), written where it belongs. */
  insertFunction(id: SigmaId): void
  resetWidths(): void
  /** A column's width in px; `null` goes back to the default. */
  setWidth(c: number, px: number | null): void
  /** Freeze the first rows and columns of this tab ({ rows: 0, cols: 0 } unfreezes). */
  freeze(freeze: Freeze): void
  structure(ops: Parameters<SheetModel["structure"]>[0]): void
  rename(id: string | null): void
  growRows(): void
  dims(): { rows: number; cols: number }
  clearError(): void
  fail(text: string): void
}

/** The model of `doc`, rebuilt only when the doc changes; null until the first render has made it. */
function useModel(doc: Y.Doc): SheetModel | null {
  const [model, setModel] = useState<SheetModel | null>(null)
  useEffect(() => {
    const next = new SheetModel(doc)
    setModel(next)
    return () => next.destroy()
  }, [doc])
  return model
}

const NO_ROOM = new Y.Doc() // an editor with no room has nothing to show

export function useSheet(room: LiveRoom | null, readOnly: boolean, artifact: ArtifactMeta, onSelection: (ctx: SelectionContext | null) => void, startComment?: () => void): Sheet | null {
  const model = useModel(room?.doc ?? NO_ROOM)
  useSyncExternalStore(model?.subscribe ?? (() => () => {}), model?.getRevision ?? (() => 0))
  const [tabId, setTabId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Sel>(single({ r: 0, c: 0 }))
  const [editing, setEditing] = useState<Editing | null>(null)
  const [renaming, rename] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The column where a run of Tab commits started: Enter ends the run by going back to it (as spreadsheets do). */
  const chain = useRef<number | null>(null)
  /** What the last copy put on the clipboard with its styles: a paste of the same text inside the app brings the styles along. */
  const copied = useRef<{ text: string; styles: Array<Array<string | undefined>> } | null>(null)

  const tab = model && model.wb.tabOrder.length ? model.tabOrFirst(tabId) : null
  const view = useSheetView(artifact.id, model, tab)
  const { rows: shown } = view
  const rows = tab?.rows.length ?? 0, cols = tab?.cols.length ?? 0
  const sel = useMemo(() => (rows && cols ? { anchor: clampPos(selected.anchor, { rows, cols }), focus: clampPos(selected.focus, { rows, cols }) } : selected), [selected, rows, cols])
  const rect = rectOf(sel)
  const activeTab = tab?.id

  // What "Pedir ao agente" and the chat panel send to the turn: the selected range and a few of its rows.
  const contextNow = (): SelectionContext | null => {
    if (!model || !tab) return null
    const range = rangeText(rect)
    const excerpt = model.copyText(tab, { ...rect, r2: Math.min(rect.r2, rect.r1 + EXCERPT_ROWS - 1) }).slice(0, EXCERPT_CHARS)
    return { artifactId: artifact.id, kind: "sheet", version: artifact.currentVersion, label: range, target: `${tab.name}!${range}`, excerpt }
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: reports the selection context only when the model, tab or selected range moves; contextNow and onSelection are recreated each render
  useEffect(() => onSelection(contextNow()), [model, activeTab, rect.r1, rect.c1, rect.r2, rect.c2])

  const fail = useCallback((text: string) => setError(text), [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the Sheet API is rebuilt when state or the workbook revision changes; the helpers it closes over are recreated each render and would defeat the memo
  return useMemo<Sheet | null>(() => {
    if (!model || !tab) return null
    const dims = () => ({ rows: tab.rows.length, cols: tab.cols.length })
    const edit = !readOnly
    /** An edit over a rectangle touches only the rows the view shows: one write per run, one undo step. */
    const over = (rect: Rect, f: (part: Rect) => void) => {
      if (!shown.changed) return f(rect)
      model.doc.transact(() => {
        for (const [r1, r2] of shown.runs(rect.r1, rect.r2)) f({ ...rect, r1, r2 })
      }, LOCAL)
    }
    const busy = () => setError(m("viewBusy"))
    const commit: Sheet["commit"] = (move) => {
      if (!editing) return true
      if (!model.setText(tab, sel.focus.r, sel.focus.c, editing.draft)) {
        setEditing({ ...editing, invalid: true })
        return false
      }
      setEditing(null)
      if (move) {
        const next = moveOnScreen(shown, sel, tab.cols.length, (s, d) => advance(s, move.key, move.shift, d))
        if (move.key === "Tab") chain.current ??= sel.focus.c
        else if (chain.current !== null) {
          setSelected(single({ r: next.focus.r, c: chain.current }))
          chain.current = null
          return true
        }
        setSelected(next)
      }
      return true
    }
    /** A paste while a view is on: each line goes to the next shown row, so nothing lands in a hidden one. */
    const pasteOnScreen = (text: string, part: Rect) => {
      const lines = gridOf(text)
      const first = shown.nearest(part.r1)
      const styles = copied.current?.text === text ? copied.current.styles : undefined
      const written: number[] = []
      model.doc.transact(() => {
        lines.forEach((line, i) => {
          if (first + i >= shown.count) return
          const r = shown.at(first + i)
          model.paste(tab, r, part.c1, line.join("\t"), styles?.[i] ? [styles[i]!] : undefined)
          written.push(r)
        })
      }, LOCAL)
      if (written.length) setSelected({ anchor: { r: Math.min(...written), c: part.c1 }, focus: { r: Math.max(...written), c: part.c1 + Math.max(...lines.map((l) => l.length)) - 1 } })
    }
    const guard = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => (edit ? f(...a) : undefined)
    return {
      model, tab, sel, rect, view, rows: shown, editing, renaming, readOnly, error, context: contextNow,
      canComment: !!startComment, comment: () => startComment?.(),
      select: (next) => {
        if (editing) commit()
        chain.current = null
        setSelected(next)
      },
      selectTab: (id) => {
        if (editing) commit()
        setTabId(id)
        setSelected(single({ r: 0, c: 0 }))
      },
      startEdit: guard((draft, origin = "cell") => setEditing(editing ? { ...editing, origin } : { draft: draft ?? model.raw(tab, sel.focus.r, sel.focus.c), invalid: false, origin })),
      setDraft: (text) => editing && setEditing({ ...editing, draft: text, invalid: false }),
      commit,
      cancel: () => setEditing(null),
      clear: guard((part = rect) => over(part, (p) => model.clear(tab, p))),
      fill: guard((source, target) => {
        if (shown.changed) return busy()
        model.fill(tab, source, target)
        setSelected({ anchor: { r: target.r1, c: target.c1 }, focus: { r: target.r2, c: target.c2 } })
      }),
      copy: (cut, part = rect) => {
        const runs = shown.changed ? shown.runs(part.r1, part.r2).map(([r1, r2]) => ({ ...part, r1, r2 })) : [part]
        const text = runs.map((run) => model.copyText(tab, run)).join("\n")
        copied.current = { text, styles: runs.flatMap((run) => model.stylesOf(tab, run)) }
        if (cut && edit) over(part, (p) => model.clear(tab, p))
        return text
      },
      paste: guard((text, part = rect) => {
        if (shown.changed) return pasteOnScreen(text, part)
        const at = model.paste(tab, part.r1, part.c1, text, copied.current?.text === text ? copied.current.styles : undefined)
        const grid = gridOf(text)
        // What did not fit in the sheet's limits was dropped: say so instead of doing it silently.
        if (at && (at.r2 - at.r1 + 1 < grid.length || at.c2 - at.c1 + 1 < Math.max(...grid.map((row) => row.length)))) setError(m("limit"))
        if (at) setSelected({ anchor: { r: at.r1, c: at.c1 }, focus: { r: at.r2, c: at.c2 } })
      }),
      setFormat: guard((format) => over(rect, (p) => model.setFormat(tab, p, format))),
      style: model.styleAt(tab, sel.focus.r, sel.focus.c),
      setStyle: guard((patch, borders) => over(rect, (p) => model.setStyle(tab, p, patch, borders))),
      clearStyle: guard(() => over(rect, (p) => model.clearStyle(tab, p))),
      decimals: guard((delta) => {
        const view = model.view(tab, sel.focus.r, sel.focus.c)
        const shown = view?.kind === "number" ? decimalsShown(view.text, locale() === "en" ? "." : ",") : 0
        const patch = decimalsPatch(model.styleAt(tab, sel.focus.r, sel.focus.c), delta, shown)
        if (patch) over(rect, (p) => model.setStyle(tab, p, patch))
      }),
      insertFunction: guard((id) => {
        if (shown.changed) return busy()
        const places = placeFunctions(rect, (r, c) => model.view(tab, r, c)?.kind === "number", tab.cols.length)
        if (!places.length) return setEditing({ draft: `=${functionToLocal(id, locale())}(`, invalid: false, origin: "cell" }) // nothing to add: the person types the range
        const missing = Math.max(...places.map((p) => p.at.r)) + 1 - tab.rows.length
        const problem = missing > 0 ? model.structure([{ op: "insert_rows", tab: tab.name, at: tab.rows.length + 1, count: missing }]) : null
        if (problem) return setError(problem)
        const grown = model.tab(tab.id) ?? tab
        model.doc.transact(() => {
          for (const p of places) model.setText(grown, p.at.r, p.at.c, formulaText(id, p.range, locale()))
        }, LOCAL)
        setSelected(single(places[0]!.at))
      }),
      resetWidths: guard(() => model.resetWidths(tab)),
      setWidth: guard((c, px) => model.setWidth(tab, c, px)),
      freeze: guard((f) => model.setFreeze(tab, f)),
      structure: guard((ops) => {
        const problem = model.structure(ops)
        if (problem) setError(problem)
      }),
      rename,
      growRows: guard(() => {
        if (tab.rows.length + 100 > LIMITS.rows) return setError(m("limit"))
        model.structure([{ op: "insert_rows", tab: tab.name, at: tab.rows.length + 1, count: 100 }])
      }),
      dims,
      clearError: () => setError(null),
      fail
    }
  }, [model, tab, sel, rect, view, editing, renaming, readOnly, error, fail, startComment, model?.revision])
}

