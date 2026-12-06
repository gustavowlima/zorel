// The editor's state in one hook: the model over the room's doc, the active tab, the selection, the cell being edited,
// and the actions a key or a menu asks for. The grid, the formula bar and the tabs only draw this and call it.
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { LIMITS, type Format, type Freeze, type Tab } from "@zorel/sheet-core"
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react"
import * as Y from "yjs"
import type { LiveRoom } from "../../shell/types"
import { m } from "./messages"
import { SheetModel, type Rect } from "./model"
import { advance, clampPos, rectOf, single, rangeText, type Sel } from "./selection"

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
  readonly editing: Editing | null
  readonly renaming: string | null
  readonly readOnly: boolean
  readonly error: string | null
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

export function useSheet(room: LiveRoom | null, readOnly: boolean, artifact: ArtifactMeta, onSelection: (ctx: SelectionContext | null) => void): Sheet | null {
  const model = useModel(room?.doc ?? NO_ROOM)
  useSyncExternalStore(model?.subscribe ?? (() => () => {}), model?.getRevision ?? (() => 0))
  const [tabId, setTabId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Sel>(single({ r: 0, c: 0 }))
  const [editing, setEditing] = useState<Editing | null>(null)
  const [renaming, rename] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const tab = model && model.wb.tabOrder.length ? model.tabOrFirst(tabId) : null
  const rows = tab?.rows.length ?? 0, cols = tab?.cols.length ?? 0
  const sel = useMemo(() => (rows && cols ? { anchor: clampPos(selected.anchor, { rows, cols }), focus: clampPos(selected.focus, { rows, cols }) } : selected), [selected, rows, cols])
  const rect = rectOf(sel)
  const activeTab = tab?.id

  // What "Pedir ao agente" and the chat panel send to the turn: the selected range and a few of its rows.
  useEffect(() => {
    if (!model || !tab) return
    const range = rangeText(rect)
    const excerpt = model.copyText(tab, { ...rect, r2: Math.min(rect.r2, rect.r1 + EXCERPT_ROWS - 1) }).slice(0, EXCERPT_CHARS)
    onSelection({ artifactId: artifact.id, kind: "sheet", version: artifact.currentVersion, label: range, target: `${tab.name}!${range}`, excerpt })
  }, [model, activeTab, rect.r1, rect.c1, rect.r2, rect.c2]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onSelection(null), []) // eslint-disable-line react-hooks/exhaustive-deps

  const fail = useCallback((text: string) => setError(text), [])

  return useMemo<Sheet | null>(() => {
    if (!model || !tab) return null
    const dims = () => ({ rows: tab.rows.length, cols: tab.cols.length })
    const edit = !readOnly
    const commit: Sheet["commit"] = (move) => {
      if (!editing) return true
      if (!model.setText(tab, sel.focus.r, sel.focus.c, editing.draft)) {
        setEditing({ ...editing, invalid: true })
        return false
      }
      setEditing(null)
      if (move) setSelected(advance(sel, move.key, move.shift, dims()))
      return true
    }
    const guard = <A extends unknown[]>(f: (...a: A) => void) => (...a: A) => (edit ? f(...a) : undefined)
    return {
      model, tab, sel, rect, editing, renaming, readOnly, error,
      select: (next) => {
        if (editing) commit()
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
      clear: guard((over = rect) => model.clear(tab, over)),
      fill: guard((source, target) => {
        model.fill(tab, source, target)
        setSelected({ anchor: { r: target.r1, c: target.c1 }, focus: { r: target.r2, c: target.c2 } })
      }),
      copy: (cut, over = rect) => {
        const text = model.copyText(tab, over)
        if (cut && edit) model.clear(tab, over)
        return text
      },
      paste: guard((text, over = rect) => {
        const at = model.paste(tab, over.r1, over.c1, text)
        if (at) setSelected({ anchor: { r: at.r1, c: at.c1 }, focus: { r: at.r2, c: at.c2 } })
      }),
      setFormat: guard((format) => model.setFormat(tab, rect, format)),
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
  }, [model, tab, sel, rect, editing, renaming, readOnly, error, fail, model?.revision])
}

