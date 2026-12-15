// The block-type dropdown of the bubble and the dock: shows the type under the caret, picking one turns the block into it.
import type { Editor } from "@tiptap/core"
import { useEditorState } from "@tiptap/react"
import { Select } from "@zorel/ui"
import { COMMANDS, type CommandId } from "./commands"
import { m } from "./messages"

/** The block types of the dropdown, in order. */
export const BLOCK_TYPES: readonly CommandId[] = ["paragraph", "h1", "h2", "h3", "bullets", "numbers", "tasks", "quote", "codeBlock"]

export function BlockTypeSelect({ editor }: { editor: Editor }) {
  const block = useEditorState({ editor, selector: ({ editor: current }) => BLOCK_TYPES.find((id) => COMMANDS[id].active(current)) ?? "paragraph" })
  return (
    <Select
      size="sm"
      variant="toolbar"
      label={m("blockType")}
      display={m(block)}
      value={block}
      lead="icon"
      options={BLOCK_TYPES.map((id) => ({ id, label: m(id), icon: COMMANDS[id].icon }))}
      onChange={(id) => COMMANDS[id as CommandId].run(editor)}
    />
  )
}
