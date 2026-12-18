// The floating bar over a text selection (same COMMANDS table as the dock and the slash menu): ask the agent, the block
// type, the four marks, a link, and "…" with everything else. What each part offers is data (BLOCK_TYPES, MARKS, the entries
// of `moreEntries`); nothing is decided by a chain of conditions on an id.
import type { Editor } from "@tiptap/core"
import { useEditorState } from "@tiptap/react"
import { BubbleMenu } from "@tiptap/react/menus"
import { ToolButton, ToolSeparator, Toolbar } from "@zorel/ui"
import { Link, CommentPlus } from "@zorel/icons"
import { AskAgentButton } from "../../shared/ask-agent-button"
import { COMMANDS, type CommandId } from "./commands"
import { ColorTool } from "./color-tools"
import { BlockTypeSelect } from "./block-type-select"
import { MoreButton } from "./more-menu"
import type { ArtifactFacts } from "../../shell/types"
import { m } from "./messages"
import { keys } from "../../shared/shortcut"
import { COMMENT_CHORD, commentLabel } from "./comment-bubble"
import { chordOf } from "./shortcuts"
import type { Panel } from "./panels"

/** The marks that stay visible in the bar. */
export const MARKS: readonly CommandId[] = ["bold", "italic", "underline", "strike", "code"]

interface Props {
  editor: Editor
  facts: () => ArtifactFacts
  wide: boolean
  onWide: () => void
  onPanel: (panel: Panel) => void
  onAsk: () => void
  chatOpen: boolean
  /** Comment on the selection (absent: the person cannot comment here). */
  onComment?: (() => void) | undefined
}

/** Focus may sit in a popover (a select's list, the "…" menu) that the bar opened: the bar stays. */
const inPopover = () => !!document.activeElement?.closest(".zr-popover, [role=listbox], [role=menu]")

export function SelectionBubble({ editor, facts, wide, onWide, onPanel, onAsk, chatOpen, onComment }: Props) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      pressed: Object.fromEntries(MARKS.map((id) => [id, COMMANDS[id].active(current)])) as Record<string, boolean>,
      link: current.isActive("link"),
      code: current.isActive("codeBlock")
    })
  })
  return (
    <BubbleMenu
      editor={editor}
      appendTo={() => document.body}
      updateDelay={100}
      options={{ placement: "top", offset: 8, flip: true, shift: { padding: 8 } }}
      shouldShow={({ editor: current, state: pm }) => current.isEditable && !pm.selection.empty && !("node" in pm.selection) && (current.isFocused || inPopover())}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the handler only keeps focus in the editor (preventDefault); the toolbar inside is the interactive part. */}
      <div className="zr-popover doc-bubble" onMouseDown={(event) => event.target instanceof HTMLElement && !event.target.closest("input") && event.preventDefault()}>
        <Toolbar label={m("bubble")}>
          <AskAgentButton label={m("askAgent")} open={chatOpen} onAsk={onAsk} />
          {onComment && <ToolButton icon={CommentPlus} label={commentLabel()} shortcut={keys(COMMENT_CHORD)} onPress={onComment} />}
          <ToolSeparator />
          <BlockTypeSelect editor={editor} />
          {!state.code && (
            <>
              <ToolSeparator />
              {MARKS.map((id) => (
                <ToolButton key={id} icon={COMMANDS[id].icon} label={m(id)} {...(chordOf(id) ? { shortcut: chordOf(id)! } : {})} pressed={state.pressed[id]} onPress={() => COMMANDS[id].run(editor)} />
              ))}
              <ToolSeparator />
              <ColorTool editor={editor} tool="textColor" />
              <ColorTool editor={editor} tool="highlight" />
              <ToolSeparator />
              <ToolButton icon={Link} label={m("link")} pressed={state.link} onPress={() => onPanel("link")} />
              <ToolSeparator />
              <MoreButton editor={editor} facts={facts} wide={wide} onPanel={onPanel} onWide={onWide} />
            </>
          )}
        </Toolbar>
      </div>
    </BubbleMenu>
  )
}
