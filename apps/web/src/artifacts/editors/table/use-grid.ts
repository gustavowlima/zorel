// The grid's state and keys: which cell is selected (by record and field ids, so a remote insert or delete does not move
// it), which one is being edited and with what, and the key table. The grid draws this and calls it.
import type { Field, TableRecord, Value } from "@zorel/table-core"
import { useCallback, useMemo, useState, type KeyboardEvent } from "react"
import { cellOf } from "./cells"
import { advance, isMoveKey, isTyping, navigate, type Pos } from "./keys"
import type { TableModel } from "./use-table"

export interface Cell { readonly record: string; readonly field: string }
export interface Editing extends Cell { readonly seed: string | undefined }

export interface Grid {
  readonly sel: Cell | null
  readonly editing: Editing | null
  /** The row index the list should keep in view (a key moved there). */
  readonly reveal: number | undefined
  select(cell: Cell | null): void
  /** Select a cell and bring its row into view (a thread was opened on it). */
  locate(cell: Cell): void
  startEdit(seed?: string): void
  commit(value: Value | null, key?: "Enter" | "Tab"): void
  cancel(): void
  /** Select a record's first cell and open it (a new record). */
  focusRecord(record: string): void
  onKeyDown(e: KeyboardEvent): void
}

interface Ctx { readonly grid: GridState; readonly e: KeyboardEvent }
interface GridState { model: TableModel; rows: readonly TableRecord[]; sel: Cell | null; field: Field | null; record: TableRecord | null; pos: Pos | null
  begin(seed?: string): void; clearCell(): void; toggle(): void; go(pos: Pos): void; page: number }

const dimsOf = (model: TableModel, rows: readonly TableRecord[]) => ({ rows: rows.length, cols: model.fields.length })

// Plain keys that are not movement or typing.
const KEYS: Readonly<Record<string, (c: Ctx) => void>> = {
  Enter: ({ grid }) => (grid.field && cellOf(grid.field).Editor ? grid.begin() : grid.toggle()),
  F2: ({ grid }) => grid.begin(),
  " ": ({ grid, e }) => { e.preventDefault(); if (grid.field && cellOf(grid.field).toggle) grid.toggle(); else grid.begin() },
  Delete: ({ grid }) => grid.clearCell(),
  Backspace: ({ grid }) => grid.clearCell(),
  // Tab leaves the grid at its last (or first, with Shift) cell instead of trapping the keyboard.
  Tab: ({ grid, e }) => {
    if (!grid.pos) return
    const next = advance(grid.pos, "Tab", e.shiftKey, dimsOf(grid.model, grid.rows))
    if (next.r === grid.pos.r && next.c === grid.pos.c) return
    e.preventDefault()
    grid.go(next)
  }
}

// With Ctrl or Cmd held: a letter does one thing each.
const COMMANDS: Readonly<Record<string, (c: Ctx) => void>> = {
  z: ({ grid, e }) => (e.shiftKey ? grid.model.actions.redo() : grid.model.actions.undo()),
  y: ({ grid }) => grid.model.actions.redo()
}

export function useGrid(model: TableModel, rows: readonly TableRecord[], page: number): Grid {
  const [sel, setSel] = useState<Cell | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [revealId, setRevealId] = useState<string | undefined>()

  const { fields } = model
  const pos = useMemo<Pos | null>(() => {
    if (!sel) return null
    const [r, c] = [rows.findIndex((x) => x.id === sel.record), fields.findIndex((f) => f.id === sel.field)]
    return r < 0 || c < 0 ? null : { r, c }
  }, [sel, rows, fields])
  const reveal = useMemo(() => { const i = revealId ? rows.findIndex((r) => r.id === revealId) : -1; return i < 0 ? undefined : i }, [revealId, rows])
  const record = pos ? rows[pos.r]! : null
  const field = pos ? fields[pos.c]! : null

  const go = useCallback((p: Pos) => {
    const [r, f] = [rows[p.r], fields[p.c]]
    if (!r || !f) return
    setSel({ record: r.id, field: f.id })
    setRevealId(r.id)
  }, [rows, fields])

  const begin = useCallback((seed?: string) => {
    if (model.readOnly || !sel || !field || !cellOf(field).Editor) return
    setEditing({ ...sel, seed })
  }, [model.readOnly, sel, field])

  const state: GridState = {
    model, rows, sel, field, record, pos, begin, go, page,
    clearCell: () => record && field && !model.readOnly && model.actions.setCell(record.id, field.id, null),
    toggle: () => {
      const toggle = field && cellOf(field).toggle
      if (toggle && record && !model.readOnly) model.actions.setCell(record.id, field.id, toggle(record.cells[field.id]))
    }
  }

  return {
    sel, editing, reveal,
    select: (cell) => { setEditing(null); setSel(cell) },
    locate: (cell) => { setEditing(null); setSel(cell); setRevealId(cell.record) },
    startEdit: begin,
    commit: (value, key) => {
      if (editing) model.actions.setCell(editing.record, editing.field, value)
      setEditing(null)
      if (key && pos) go(advance(pos, key, false, dimsOf(model, rows)))
    },
    cancel: () => setEditing(null),
    focusRecord: (id) => {
      const first = fields[0]
      if (!first) return
      setSel({ record: id, field: first.id })
      setRevealId(id)
      setEditing(cellOf(first).Editor ? { record: id, field: first.id, seed: undefined } : null)
    },
    onKeyDown: (e) => {
      const ctx = { grid: state, e }
      const mod = e.ctrlKey || e.metaKey
      if (mod && !isMoveKey(e.key)) {
        const run = COMMANDS[e.key.toLowerCase()]
        if (run) { e.preventDefault(); run(ctx) }
        return
      }
      if (isMoveKey(e.key)) {
        const from = pos ?? { r: 0, c: 0 }
        const next = pos ? navigate(from, e.key, dimsOf(model, rows), page, mod) : from
        if (next) { e.preventDefault(); go(next) }
        return
      }
      const run = Object.hasOwn(KEYS, e.key) ? KEYS[e.key] : undefined
      if (run && pos) { if (e.key !== " " && e.key !== "Tab") e.preventDefault(); return run(ctx) }
      if (pos && field && isTyping(e) && cellOf(field).typing) {
        e.preventDefault()
        begin(e.key)
      }
    }
  }
}
