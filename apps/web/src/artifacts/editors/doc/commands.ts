// The editor's commands by id, one lookup table: the toolbar, the menus and the keyboard run the same entries.
import type { Editor } from "@tiptap/core"
import { Bold, Code, Code2, Heading1, Heading2, Heading3, Italic, List, ListChecks, ListOrdered, Pilcrow, Quote, Strikethrough, Underline, type LucideIcon } from "lucide-react"

export interface Command {
  readonly icon: LucideIcon
  readonly active: (editor: Editor) => boolean
  readonly run: (editor: Editor) => void
}

const chain = (editor: Editor) => editor.chain().focus()
const isTask = (e: Editor) => e.isActive("listItem") && e.getAttributes("listItem").task != null

export const COMMANDS = {
  paragraph: { icon: Pilcrow, active: (e) => e.isActive("paragraph"), run: (e) => void chain(e).setParagraph().run() },
  h1: { icon: Heading1, active: (e) => e.isActive("heading", { level: 1 }), run: (e) => void chain(e).toggleHeading({ level: 1 }).run() },
  h2: { icon: Heading2, active: (e) => e.isActive("heading", { level: 2 }), run: (e) => void chain(e).toggleHeading({ level: 2 }).run() },
  h3: { icon: Heading3, active: (e) => e.isActive("heading", { level: 3 }), run: (e) => void chain(e).toggleHeading({ level: 3 }).run() },
  bold: { icon: Bold, active: (e) => e.isActive("bold"), run: (e) => void chain(e).toggleBold().run() },
  italic: { icon: Italic, active: (e) => e.isActive("italic"), run: (e) => void chain(e).toggleItalic().run() },
  underline: { icon: Underline, active: (e) => e.isActive("underline"), run: (e) => void chain(e).toggleUnderline().run() },
  strike: { icon: Strikethrough, active: (e) => e.isActive("strike"), run: (e) => void chain(e).toggleStrike().run() },
  code: { icon: Code, active: (e) => e.isActive("code"), run: (e) => void chain(e).toggleCode().run() },
  bullets: { icon: List, active: (e) => e.isActive("bulletList") && !isTask(e), run: (e) => void chain(e).toggleBulletList().run() },
  numbers: { icon: ListOrdered, active: (e) => e.isActive("orderedList"), run: (e) => void chain(e).toggleOrderedList().run() },
  // A checklist is a bullet list whose items carry a checkbox (`task: false`), as doc-core's schema keeps it.
  tasks: {
    icon: ListChecks,
    active: isTask,
    run: (e) => {
      const on = isTask(e)
      if (!e.isActive("bulletList")) chain(e).toggleBulletList().run()
      chain(e).updateAttributes("listItem", { task: on ? null : false }).run()
    }
  },
  quote: { icon: Quote, active: (e) => e.isActive("blockquote"), run: (e) => void chain(e).toggleBlockquote().run() },
  codeBlock: { icon: Code2, active: (e) => e.isActive("codeBlock"), run: (e) => void chain(e).toggleCodeBlock().run() }
} as const satisfies Record<string, Command>

export type CommandId = keyof typeof COMMANDS
export const isCommand = (id: string): id is CommandId => id in COMMANDS

/** Toolbar groups in order; a separator goes between groups. The history and link tools are drawn by the toolbar itself. */
export const GROUPS: ReadonlyArray<ReadonlyArray<CommandId>> = [
  ["paragraph", "h1", "h2", "h3"],
  ["bold", "italic", "underline", "strike", "code"],
  ["bullets", "numbers", "tasks", "quote", "codeBlock"]
]

/** Table edits by id (the table cell menu); they act on the cell the caret is in. */
export const TABLE_COMMANDS = {
  rowBefore: (e) => void chain(e).addRowBefore().run(),
  rowAfter: (e) => void chain(e).addRowAfter().run(),
  colBefore: (e) => void chain(e).addColumnBefore().run(),
  colAfter: (e) => void chain(e).addColumnAfter().run(),
  rowDelete: (e) => void chain(e).deleteRow().run(),
  colDelete: (e) => void chain(e).deleteColumn().run(),
  tableDelete: (e) => void chain(e).deleteTable().run()
} as const satisfies Record<string, (editor: Editor) => void>

export type TableCommandId = keyof typeof TABLE_COMMANDS
export const isTableCommand = (id: string): id is TableCommandId => id in TABLE_COMMANDS

/** A 3 by 3 table with a header row, at the caret. */
export const insertTable = (editor: Editor) => void chain(editor).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
