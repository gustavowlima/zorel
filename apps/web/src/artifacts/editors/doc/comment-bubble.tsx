// "Comment" over selected text in a document nobody here can edit (the `comment` level): the editor is read-only, the text can
// still be selected, and the selection is what the comment is about.
import type { Editor } from "@tiptap/core"
import { BubbleMenu } from "@tiptap/react/menus"
import { ToolButton, Toolbar } from "@zorel/ui"
import { CommentPlus } from "@zorel/icons"
import { m } from "../../comments/messages"
import { keys } from "../../shared/shortcut"

export const COMMENT_CHORD = "Mod+Alt+M"
export const commentLabel = () => m("commentAction")

export function CommentBubble({ editor, onComment }: { editor: Editor; onComment: () => void }) {
  return (
    <BubbleMenu
      editor={editor}
      appendTo={() => document.body}
      updateDelay={100}
      options={{ placement: "top", offset: 8, flip: true, shift: { padding: 8 } }}
      shouldShow={({ editor: current, state: pm }) => !current.isEditable && !pm.selection.empty && !("node" in pm.selection)}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the handler only keeps focus in the editor (preventDefault); the toolbar inside is the interactive part. */}
      <div className="zr-popover doc-bubble" onMouseDown={(event) => event.preventDefault()}>
        <Toolbar label={commentLabel()}>
          <ToolButton icon={CommentPlus} label={commentLabel()} shortcut={keys(COMMENT_CHORD)} onPress={onComment} />
        </Toolbar>
      </div>
    </BubbleMenu>
  )
}
