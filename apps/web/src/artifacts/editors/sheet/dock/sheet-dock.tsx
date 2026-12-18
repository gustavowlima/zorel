// The sheet's floating dock: the shared Dock over this editor's groups (dock-groups.tsx), the "…" menu and the
// ask-the-agent button. Nothing here knows how a tool works; the groups carry that.
import { AskAgentButton } from "../../../shared/ask-agent-button"
import { Dock } from "../../../shared/dock"
import { FindButton } from "../../../shared/find/find-bar"
import { m } from "../messages"
import type { Sheet } from "../use-sheet"
import { overflowRows, sheetGroups } from "./dock-groups"

export function SheetDock({ sheet, chatOpen, onAsk, onFind }: { sheet: Sheet; chatOpen: boolean; onAsk: () => void; onFind: () => void }) {
  return (
    <Dock label={m("dock")}>
      {sheetGroups(sheet)}
      <Dock.Group id="find"><FindButton onPress={onFind} /></Dock.Group>
      <Dock.Overflow label={m("more")} rows={overflowRows(sheet)} />
      <Dock.Trailing>
        <AskAgentButton label={m("askAgent")} open={chatOpen} onAsk={onAsk} />
      </Dock.Trailing>
    </Dock>
  )
}
