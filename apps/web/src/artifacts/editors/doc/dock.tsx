// The doc's dock: the shared Dock over the main tools, always there while the document is editable. The tools are tables
// (history, insert) over the same COMMANDS as the bubble and the "/" menu; the block type select and "…" are custom children.
// No group has a foldRank: the select and the "…" menu cannot fold, so the doc dock never folds.
import type { Editor } from "@tiptap/core"
import { locale } from "@zorel/i18n"
import { useEditorState } from "@tiptap/react"
import { ListCheck, List, ImageIcon, Redo, Table, Undo, type ZIcon } from "@zorel/icons"
import type { ArtifactFacts } from "../../shell/types"
import { BlockTypeSelect } from "./block-type-select"
import { COMMANDS, insertTable } from "./commands"
import { ColorTool } from "./color-tools"
import { AskAgentButton } from "../../shared/ask-agent-button"
import { Dock } from "../../shared/dock"
import { FindButton } from "../../shared/find/find-bar"
import { m } from "./messages"
import { chordOf } from "./shortcuts"
import { MoreButton, counts } from "./more-menu"
import type { Panel } from "./panels"

type Key = Parameters<typeof m>[0]
interface Tool {
  readonly id: string
  readonly icon: ZIcon
  readonly label: Key
  readonly run: (editor: Editor, props: DockProps) => void
  /** Disabled while this says no (history: nothing to undo). */
  readonly enabled?: (editor: Editor) => boolean
  readonly pressed?: (editor: Editor) => boolean
}

export const history: readonly Tool[] = [
  { id: "undo", icon: Undo, label: "undo", run: (e) => void e.chain().focus().undo().run(), enabled: (e) => !!e.can().undo?.() },
  { id: "redo", icon: Redo, label: "redo", run: (e) => void e.chain().focus().redo().run(), enabled: (e) => !!e.can().redo?.() }
]
export const insert: readonly Tool[] = [
  { id: "table", icon: Table, label: "table", run: (e) => insertTable(e) },
  { id: "image", icon: ImageIcon, label: "image", run: (_, p) => p.onPanel("image") },
  { id: "tasks", icon: ListCheck, label: "tasks", run: (e) => COMMANDS.tasks.run(e), pressed: (e) => COMMANDS.tasks.active(e) },
  { id: "bullets", icon: List, label: "bullets", run: (e) => COMMANDS.bullets.run(e), pressed: (e) => COMMANDS.bullets.active(e) }
]

export interface DockProps {
  editor: Editor
  facts: () => ArtifactFacts
  wide: boolean
  onWide: () => void
  onPanel: (panel: Panel) => void
  onAsk: () => void
  chatOpen: boolean
  /** Opens the find bar. */
  onFind: () => void
}

export function DocDock(props: DockProps) {
  const { editor } = props
  // One snapshot of what every tool needs to draw itself; the editor tells when it changes.
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => Object.fromEntries([...history, ...insert].map((t) => [t.id, { enabled: t.enabled?.(current) ?? true, pressed: t.pressed?.(current) ?? undefined }]))
  })
  // A quiet word count of the whole document at the dock's end (the "..." menu keeps the words and characters, and the selection's).
  const words = useEditorState({ editor, selector: ({ editor: current }) => counts(current.state.doc.textBetween(0, current.state.doc.content.size, " ")).words })
  const draw = (tool: Tool) => (
    <Dock.Button key={tool.id} id={tool.id} icon={tool.icon} label={m(tool.label)} {...(chordOf(tool.id) ? { shortcut: chordOf(tool.id)! } : {})} disabled={!state[tool.id]?.enabled} pressed={state[tool.id]?.pressed} onPress={() => tool.run(editor, props)} />
  )
  return (
    <Dock label={m("dock")} mode="sticky">
      <Dock.Group id="history">{history.map(draw)}</Dock.Group>
      <Dock.Group id="insert">
        <BlockTypeSelect editor={editor} />
        {insert.map(draw)}
      </Dock.Group>
      <Dock.Group id="colors">
        <ColorTool editor={editor} tool="textColor" />
        <ColorTool editor={editor} tool="highlight" />
      </Dock.Group>
      <Dock.Group id="find"><FindButton onPress={props.onFind} /></Dock.Group>
      <Dock.Group id="more">
        <MoreButton editor={editor} facts={props.facts} wide={props.wide} onPanel={props.onPanel} onWide={props.onWide} above />
      </Dock.Group>
      <Dock.Trailing>
        <span className="px-2 text-label whitespace-nowrap tabular-nums text-fg-muted" data-part="word-count">{words === 1 ? m("wordsOne") : m("countWords", { n: new Intl.NumberFormat(locale()).format(words) })}</span>
        <AskAgentButton label={m("askAgent")} open={props.chatOpen} onAsk={props.onAsk} />
      </Dock.Trailing>
    </Dock>
  )
}
