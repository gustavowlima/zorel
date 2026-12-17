// "Pedir ao agente": the one button every editor's toolbar ends with (the document's dock and floating bar, the sheet's and the
// board's toolbars). It opens the Conversa panel (a second press closes it) and shows pressed while the panel is open.
import { ToolButton } from "@zorel/ui"
import { CommentIcon } from "@zorel/icons"

export function AskAgentButton({ label, open, onAsk }: { label: string; open: boolean; onAsk: () => void }) {
  return <ToolButton icon={CommentIcon} label={label} text={label} pressed={open} onPress={onAsk} />
}
