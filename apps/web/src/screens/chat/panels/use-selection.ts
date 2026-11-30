// The tree's selection: the rows picked, the cursor (the row the keys move) and the anchor a Shift range starts from.
// A pure reducer so the keyboard and click rules are tested without rendering the tree.
import { useReducer } from "react"
import { between } from "./files-tree"

type Row = { path: string }

export interface Selection {
  selected: string[]
  cursor: string | null
  anchor: string | null
}

export type SelectionAction =
  | { type: "click"; path: string; rows: readonly Row[]; toggle: boolean; extend: boolean }
  | { type: "step"; delta: number; extend: boolean; rows: readonly Row[] }
  | { type: "only"; path: string }
  | { type: "clear" }
  | { type: "reset" }

export const NO_SELECTION: Selection = { selected: [], cursor: null, anchor: null }

export function selectionReducer(state: Selection, action: SelectionAction): Selection {
  switch (action.type) {
    case "click": {
      const { path } = action
      if (action.toggle) {
        const selected = state.selected.includes(path) ? state.selected.filter((p) => p !== path) : [...state.selected, path]
        return { selected, anchor: path, cursor: path }
      }
      if (action.extend) return { ...state, selected: between(action.rows, state.anchor ?? state.cursor ?? path, path), cursor: path }
      return { selected: [path], anchor: path, cursor: path }
    }
    case "step": {
      const { rows } = action
      if (rows.length === 0) return state
      const at = rows.findIndex((r) => r.path === state.cursor)
      const next = at < 0 ? 0 : Math.min(Math.max(at + action.delta, 0), rows.length - 1)
      const path = rows[next]?.path
      if (path === undefined) return state
      if (!action.extend) return { selected: [path], anchor: path, cursor: path }
      const from = state.anchor ?? state.cursor ?? path
      return { selected: between(rows, from, path), anchor: from, cursor: path }
    }
    case "only":
      return { ...state, selected: [action.path] }
    case "clear":
      return { ...state, selected: [] }
    case "reset":
      return { ...state, selected: [], anchor: null }
  }
}

export const useSelection = () => useReducer(selectionReducer, NO_SELECTION)
