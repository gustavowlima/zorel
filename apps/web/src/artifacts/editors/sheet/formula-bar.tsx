// The cell's address and its value or formula. It edits the same draft as the cell editor, so the two always agree.
import { cx } from "@zorel/ui"
import { CORNER } from "../chrome"
import { FormulaInput } from "./formula-input"
import { A1 } from "./selection"
import { editKeyDown } from "./use-grid-keys"
import { m } from "./messages"
import type { Sheet } from "./use-sheet"

export function FormulaBar({ sheet }: { sheet: Sheet }) {
  const { model, tab, sel, editing, readOnly } = sheet
  const value = editing ? editing.draft : model.raw(tab, sel.focus.r, sel.focus.c)
  return (
    <div className="flex items-center gap-2 p-2">
      <span className={cx("inline-flex h-(--control-h-sm) min-w-18 flex-none items-center justify-center bg-field px-2 text-small tabular-nums text-fg-secondary", CORNER)} role="group" aria-label={m("cellAddress")}>
        {A1(sel.focus)}
      </span>
      <FormulaInput
        data-part="formula-input"
        className={cx("relative h-(--control-h-sm) min-w-0 flex-1 bg-field has-aria-invalid:shadow-[inset_0_0_0_1px_var(--color-danger)]", CORNER)}
        pad="px-2.5"
        value={value}
        caret={editing?.caret}
        readOnly={readOnly}
        aria-label={m("formulaBar")}
        placeholder={m("formulaPlaceholder")}
        aria-invalid={!!editing?.invalid || undefined}
        aria-describedby={editing?.invalid ? "formula-error" : undefined}
        onFocus={() => sheet.startEdit(undefined, "bar")}
        onChange={(e) => sheet.setDraft(e.target.value)}
        onKeyDown={(e) => editKeyDown(e, sheet, () => (e.target as HTMLElement).blur())}
      />
      {editing?.invalid && (
        <span id="formula-error" className="text-small-sm text-danger" role="alert">
          {m(editing.invalid === "option" ? "badOption" : "badFormula")}
        </span>
      )}
    </div>
  )
}
