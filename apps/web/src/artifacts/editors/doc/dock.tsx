// The doc's dock: the shared Dock with the block type, the insert menu (the "/" menu's own items), the colours and "…", always there
// while the document is editable. No group has a foldRank: the select and the "…" menu cannot fold, so the doc dock never folds.
import type { Editor } from "@tiptap/core"
import { Plus } from "@zorel/icons"
import type { ArtifactFacts } from "../../shell/types"
import { BLOCK_TYPES, BlockTypeSelect } from "./block-type-select"
import { ColorTool } from "./color-tools"
import { AskAgentButton } from "../../shared/ask-agent-button"
import { Dock } from "../../shared/dock"
import type { DockRow } from "../../shared/dock-types"
import { historyGroup, type History } from "../../shared/history"
import { m } from "./messages"
import { MoreButton } from "./more-menu"
import type { Panel } from "./panels"
import { slashItems, type SlashActions } from "./slash"

export interface DockProps {
  editor: Editor
  facts: () => ArtifactFacts
  /** On a phone: the dock has undo and redo. */
  history: History | null
  wide: boolean
  onWide: () => void
  onPanel: (panel: Panel) => void
  /** What inserting a sheet does. */
  actions: SlashActions
  onAsk: () => void
  chatOpen: boolean
}

/** What the "/" menu inserts, without the block types: those are the select beside it. */
export const insertRows = ({ editor, facts, onPanel, actions }: Pick<DockProps, "editor" | "facts" | "onPanel" | "actions">): DockRow[] => {
  const rows = (group: "insert" | "info") => slashItems("", facts())
    .filter((item) => item.group === group && !(BLOCK_TYPES as readonly string[]).includes(item.id))
    .map((item): DockRow => ({ type: "row", id: item.id, label: m(item.title), icon: item.icon, onPress: () => item.run(editor, onPanel, actions) }))
  const info = rows("info")
  return [...rows("insert"), ...(info.length ? [{ type: "section", label: m("group.info") } as const, ...info] : [])]
}

export function DocDock(props: DockProps) {
  const { editor, history } = props
  return (
    <Dock label={m("dock")} mode="sticky">
      {history && historyGroup(history)}
      <Dock.Group id="block"><BlockTypeSelect editor={editor} /></Dock.Group>
      <Dock.Group id="insert"><Dock.Menu icon={Plus} label={m("group.insert")} text={m("group.insert")} rows={insertRows(props)} /></Dock.Group>
      <Dock.Group id="colors">
        <ColorTool editor={editor} tool="textColor" />
        <ColorTool editor={editor} tool="highlight" />
      </Dock.Group>
      <Dock.Group id="more"><MoreButton editor={editor} wide={props.wide} onWide={props.onWide} above /></Dock.Group>
      <Dock.Trailing>
        <AskAgentButton label={m("askAgent")} open={props.chatOpen} onAsk={props.onAsk} />
      </Dock.Trailing>
    </Dock>
  )
}
