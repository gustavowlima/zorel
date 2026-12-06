// Undo, redo and the number formats, on the shared toolbar (one tab stop, arrows move between the tools).
import { ToolButton, ToolSeparator, Toolbar } from "@zorel/ui"
import { CalendarDays, DollarSign, Hash, Percent, Redo2, Undo2 } from "lucide-react"
import { ACTIONS } from "./actions"
import { m } from "./messages"
import type { Sheet } from "./use-sheet"

const FORMATS = [
  { id: "format-number", icon: Hash, label: () => m("formatNumber") },
  { id: "format-currency", icon: DollarSign, label: () => m("formatCurrency") },
  { id: "format-percent", icon: Percent, label: () => m("formatPercent") },
  { id: "format-date", icon: CalendarDays, label: () => m("formatDate") }
] as const

export function SheetToolbar({ sheet }: { sheet: Sheet }) {
  const { model, readOnly } = sheet
  return (
    <Toolbar label={m("toolbar")}>
      <ToolButton icon={Undo2} label={m("undo")} disabled={readOnly || !model.canUndo()} onPress={model.undo} />
      <ToolButton icon={Redo2} label={m("redo")} disabled={readOnly || !model.canRedo()} onPress={model.redo} />
      <ToolSeparator />
      {FORMATS.map(({ id, icon, label }) => (
        <ToolButton key={id} icon={icon} label={label()} disabled={readOnly} onPress={() => void ACTIONS[id]?.(sheet, { kind: "cell" })} />
      ))}
    </Toolbar>
  )
}
