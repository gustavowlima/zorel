// The editor's commands by id, one lookup table: the toolbar, the menus and the keyboard run the same entries.
import type { Editor } from "@tiptap/core"
import {
  Bold,
  Collapse,
  Code,
  Minus,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListCheck,
  ListOrdered,
  Pilcrow,
  Quote,
  Strikethrough,
  Underline,
  type ZIcon
} from "@zorel/icons"

export interface Command {
  readonly icon: ZIcon
  readonly active: (editor: Editor) => boolean
  readonly run: (editor: Editor) => void
}

const chain = (editor: Editor) => editor.chain().focus()
const isTask = (e: Editor) => e.isActive("listItem") && e.getAttributes("listItem").task != null

const PARAGRAPH = { type: "paragraph" }

/** An empty collapsible section at the caret (the caret lands in its summary). */
export const insertDetails = (editor: Editor): void => {
  const { from } = editor.state.selection
  editor.chain().focus().insertContent({ type: "details", content: [{ type: "detailsSummary" }, PARAGRAPH] }).setTextSelection(from + 1).run()
}

/** The top-level block at the caret becomes a collapsible section: a text block gives its text as the summary, any other block goes in the body. */
export const wrapInDetails = (editor: Editor): void => {
  const { $from } = editor.state.selection
  if ($from.depth < 1) {
    insertDetails(editor)
    return
  }
  const start = $from.before(1)
  const node = $from.node(1)
  const summary = node.isTextblock ? [{ type: "detailsSummary", content: node.content.toJSON() ?? [] }, PARAGRAPH] : [{ type: "detailsSummary" }, node.toJSON()]
  editor.chain().focus().insertContentAt({ from: start, to: start + node.nodeSize }, { type: "details", content: summary }).run()
}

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
    icon: ListCheck,
    active: isTask,
    run: (e) => {
      const on = isTask(e)
      if (!e.isActive("bulletList")) chain(e).toggleBulletList().run()
      chain(e).updateAttributes("listItem", { task: on ? null : false }).run()
    }
  },
  quote: { icon: Quote, active: (e) => e.isActive("blockquote"), run: (e) => void chain(e).toggleBlockquote().run() },
  codeBlock: { icon: Code, active: (e) => e.isActive("codeBlock"), run: (e) => void chain(e).toggleCodeBlock().run() },
  // The divider is a "rule" in doc-core's Markdown (`---`), so it survives a saved version.
  details: { icon: Collapse, active: (e) => e.isActive("details"), run: (e) => insertDetails(e) },
  rule: { icon: Minus, active: () => false, run: (e) => void chain(e).setHorizontalRule().run() }
} as const satisfies Record<string, Command>

export type CommandId = keyof typeof COMMANDS
export const isCommand = (id: string): id is CommandId => id in COMMANDS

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
