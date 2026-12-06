// The cell's address and its value or formula. It edits the same draft as the cell editor, so the two always agree.
import { A1 } from "./selection"
import { editKeyDown } from "./use-grid-keys"
import { m } from "./messages"
import type { Sheet } from "./use-sheet"

export function FormulaBar({ sheet }: { sheet: Sheet }) {
  const { model, tab, sel, editing, readOnly } = sheet
  const value = editing ? editing.draft : model.raw(tab, sel.focus.r, sel.focus.c)
  return (
    <div className="sheet-formula">
      <span className="sheet-address" aria-label={m("cellAddress")}>
        {A1(sel.focus)}
      </span>
      <input
        className="sheet-formula-input"
        value={value}
        readOnly={readOnly}
        spellCheck={false}
        autoComplete="off"
        aria-label={m("formulaBar")}
        aria-invalid={editing?.invalid || undefined}
        onFocus={() => sheet.startEdit(undefined, "bar")}
        onChange={(e) => sheet.setDraft(e.target.value)}
        onKeyDown={(e) => editKeyDown(e, sheet, () => (e.target as HTMLElement).blur())}
      />
      {editing?.invalid && (
        <span className="sheet-formula-error" role="alert">
          {m("badFormula")}
        </span>
      )}
    </div>
  )
}
