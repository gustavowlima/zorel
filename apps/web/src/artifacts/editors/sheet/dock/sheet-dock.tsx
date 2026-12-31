// The sheet's floating dock: the shared Dock over this editor's groups (dock-groups.tsx), the "…" menu and the
// ask-the-agent button. Nothing here knows how a tool works; the groups carry that.
import { AskAgentButton } from "../../../shared/ask-agent-button"
import { Dock } from "../../../shared/dock"
import { historyGroup, type History } from "../../../shared/history"
import { m } from "../messages"
import type { Sheet } from "../use-sheet"
import { overflowRows, sheetGroups } from "./dock-groups"

export function SheetDock({ sheet, history, chatOpen, onAsk }: { sheet: Sheet; /** on a phone: the dock has undo and redo */ history: History | null; chatOpen: boolean; onAsk: () => void }) {
  return (
    <Dock label={m("dock")}>
      {history && historyGroup(history)}
      {sheetGroups(sheet)}
      <Dock.Overflow label={m("more")} rows={overflowRows(sheet)} />
      <Dock.Trailing>
        <AskAgentButton label={m("askAgent")} open={chatOpen} onAsk={onAsk} />
      </Dock.Trailing>
    </Dock>
  )
}
