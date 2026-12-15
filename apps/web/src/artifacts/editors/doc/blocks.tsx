// Block handles (block-style): on hover of a block, a "+" (a new block below, with the "/" menu open) and a grip that
// drags the block to a new place and, pressed, opens the block menu (turn into, duplicate, delete). The menu is data
// (`blockEntries`) and its actions a table (`blockActions`); both work on the node the handle is at.
import type { Editor } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import DragHandle from "@tiptap/extension-drag-handle-react"
import type { MenuEntry } from "@zorel/client"
import { ContextMenu, ToolButton } from "@zorel/ui"
import { Grip, Plus } from "@zorel/icons"
import { useState } from "react"
import { menuIcon } from "../../shared/menu-icons"
import { BLOCK_TYPES } from "./block-type-select"
import { COMMANDS, type CommandId, wrapInDetails } from "./commands"
import { m } from "./messages"
import { chordOf } from "./shortcuts"

interface Target {
  readonly pos: number
  readonly node: PMNode
}

/** The block menu: the types the block can become (by the same commands), then duplicate and delete. */
export const blockEntries = (): MenuEntry[] => [
  { type: "section", label: m("turnInto") },
  ...BLOCK_TYPES.map((id): MenuEntry => ({ type: "item", id: `to:${id}`, label: m(id), ...(chordOf(id) && { shortcut: chordOf(id) }) })),
  { type: "separator" },
  { type: "item", id: "wrapDetails", label: m("detailsWrap") },
  { type: "item", id: "duplicate", label: m("duplicate") },
  { type: "item", id: "delete", label: m("deleteBlock"), danger: true }
]

const range = (t: Target) => ({ from: t.pos, to: t.pos + t.node.nodeSize })

/** What each block-menu id does to the block at `target`. */
export const blockActions = (editor: Editor, target: Target): Record<string, () => void> => ({
  duplicate: () => void editor.chain().focus().insertContentAt(range(target).to, target.node.toJSON()).run(),
  delete: () => void editor.chain().focus().deleteRange(range(target)).run(),
  wrapDetails: () => {
    editor.chain().focus().setTextSelection(target.pos + 1).run()
    wrapInDetails(editor)
  },
  ...Object.fromEntries(
    BLOCK_TYPES.map((id) => [`to:${id}`, () => {
      // The caret goes into the block first: the commands act on the selection.
      editor.chain().focus().setTextSelection(target.pos + 1).run()
      COMMANDS[id as CommandId].run(editor)
    }])
  )
})

/** "+": an empty paragraph after the block with a "/" in it, which opens the slash menu. */
export const addBelow = (editor: Editor, target: Target) => {
  const at = range(target).to
  editor.chain().focus().insertContentAt(at, { type: "paragraph", content: [{ type: "text", text: "/" }] }).setTextSelection(at + 2).run()
}

/** The handle sits at the block's top: nudge it up by half of what it is taller than the block's first line, so it is centred on that line. */
const centreOnFirstLine = (editor: Editor, pos: number): void => {
  const handle = document.querySelector<HTMLElement>(".doc-handle")
  const dom = pos >= 0 ? editor.view.nodeDOM(pos) : null
  if (!handle || !(dom instanceof HTMLElement)) return
  const line = Number.parseFloat(getComputedStyle(dom).lineHeight)
  handle.style.setProperty("--handle-line", `${Number.isFinite(line) ? line : 21}px`)
}

export function BlockHandles({ editor }: { editor: Editor }) {
  const [target, setTarget] = useState<Target | null>(null)
  const [menu, setMenu] = useState<{ at: Element; target: Target } | null>(null)
  return (
    <>
      <DragHandle editor={editor} className="doc-handle mt-[calc((var(--handle-line,var(--leading-body))-var(--control-h-sm))/2)] flex items-center pr-1" onNodeChange={({ node, pos }) => { setTarget(node && pos >= 0 ? { node, pos } : null); centreOnFirstLine(editor, node && pos >= 0 ? pos : -1) }}>
        <ToolButton icon={Plus} label={m("addBlock")} className="doc-handle-btn" onPress={() => target && addBelow(editor, target)} />
        <ToolButton
          icon={Grip}
          label={m("blockMenu")}
          className="doc-handle-btn"
          onPress={(event) => {
            if (target) setMenu({ at: event.target, target })
          }}
        />
      </DragHandle>
      {menu && <ContextMenu at={menu.at} iconOf={menuIcon} label={m("blockMenu")} entries={blockEntries()} onAction={(id) => blockActions(editor, menu.target)[id]?.()} onClose={() => setMenu(null)} />}
    </>
  )
}
