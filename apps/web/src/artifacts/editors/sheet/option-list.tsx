// The options of a dropdown cell, in a menu under it: picking one writes it.
import { FloatingPanel } from "@zorel/ui"
import { Rows } from "../../shared/dock-menu"
import { m } from "./messages"
import type { Sheet } from "./use-sheet"

export function OptionList({ sheet, anchor, onClose }: { sheet: Sheet; anchor: Element; onClose: () => void }) {
  const { r, c } = sheet.sel.focus
  const now = sheet.model.view(sheet.tab, r, c)?.text
  const options = sheet.model.optionsAt(sheet.tab, r, c) ?? []
  return (
    // The panel is in a portal, but React bubbles its keys to the grid, which would move the selection.
    <div className="contents" onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <FloatingPanel anchor={anchor} placement="bottom-start" gap={4} onDismiss={onClose} restoreFocus style={{ maxHeight: "min(320px, 50vh)", overflowY: "auto" }}>
        <Rows label={m("listShow")} close={onClose} rows={options.map((option, i) => ({ type: "row" as const, id: String(i), label: option, checked: option === now, onPress: () => sheet.put(option) }))} />
      </FloatingPanel>
    </div>
  )
}
