// The "/" menu of the document (block-style): typing "/" at the start of a block or after a space lists the block
// commands, filtered as the query grows. The items are a table; each one runs the same entry of commands.ts the toolbar
// and the menus use (or the table / image / link tools the toolbar has), after the "/query" text is deleted.
import { type Editor, Extension, type Range } from "@tiptap/core"
import { PluginKey } from "@tiptap/pm/state"
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion"
import { type ZIcon, Mention, Database, ImageIcon, Layers, Info, Link, Table } from "@zorel/icons"
import type { FieldKind } from "@zorel/doc-core"
import type { ArtifactFacts } from "../../shell/types"
import { fieldText } from "../../shell/field-text"
import { COMMANDS, type CommandId, insertTable } from "./commands"
import { keys } from "../../shared/shortcut"
import { m } from "./messages"
import { settled } from "./suggestion-menu"
import type { Panel } from "./panels"
import { stepIndex } from "@zorel/ui"

type Key = Parameters<typeof m>[0]
type Group = "text" | "lists" | "insert" | "info"

/** What an item may ask of the editor around it that the text commands cannot do (creating an artifact). */
export interface SlashActions {
  /** A new data table owned by this document, shown in place at the caret. */
  dataTable(): void
}

export interface SlashItem {
  readonly id: string
  readonly group: Group
  readonly icon: ZIcon
  /** Names the item (the toolbar's own label) and its hint (`hint.<id>`). */
  readonly title: Key
  readonly run: (editor: Editor, panel: (panel: Panel) => void, actions?: SlashActions) => void
  /** An information item: the live field it inserts; hidden when the artifact does not have that value. */
  readonly field?: FieldKind
  /** What typing in the editor does the same (the Markdown trigger or the chord), shown quietly at the row's end. */
  readonly shortcut?: string
}

// A live field (`{{kind}}` in the saved Markdown): drawn from the artifact's facts and updated by itself.
const info = (id: string, title: Key, field: FieldKind): SlashItem => ({
  id, group: "info", icon: Info, title, field, run: (editor) => void editor.chain().focus().insertContent({ type: "field", attrs: { kind: field } }).run()
})

/** The Markdown typed at the start of a block that makes the same block. */
const MARKDOWN: Readonly<Record<string, string>> = { h1: "#", h2: "##", h3: "###", bullets: "-", numbers: "1.", tasks: "[]", quote: ">", codeBlock: "```", rule: "---" }

const fromCommand = (id: CommandId, group: Group): SlashItem => ({ id, group, icon: COMMANDS[id].icon, title: id, run: (editor) => COMMANDS[id].run(editor), ...(MARKDOWN[id] && { shortcut: MARKDOWN[id] }) })

/** In menu order; the groups are the order of first appearance. */
export const SLASH_ITEMS: readonly SlashItem[] = [
  fromCommand("paragraph", "text"),
  fromCommand("h1", "text"),
  fromCommand("h2", "text"),
  fromCommand("h3", "text"),
  fromCommand("bullets", "lists"),
  fromCommand("numbers", "lists"),
  fromCommand("tasks", "lists"),
  fromCommand("quote", "insert"),
  fromCommand("codeBlock", "insert"),
  fromCommand("rule", "insert"),
  fromCommand("details", "insert"),
  { id: "table", group: "insert", icon: Table, title: "table", run: (editor) => insertTable(editor) },
  // A new table artifact owned by this document, shown in place and editable; "table" above stays the simple text table.
  { id: "dataTable", group: "insert", icon: Database, title: "dataTable", run: (_editor, _panel, actions) => actions?.dataTable() },
  { id: "image", group: "insert", icon: ImageIcon, title: "image", run: (_editor, panel) => panel("image") },
  { id: "embed", group: "insert", icon: Layers, title: "embed", run: (_editor, panel) => panel("embed") },
  // "@" opens the picker of pages and sections (link-picker.ts): the item types it for the person.
  { id: "pageLink", group: "insert", icon: Mention, title: "pageLink", shortcut: "@", run: (editor) => void editor.chain().focus().insertContent("@").run() },
  { id: "link", group: "insert", icon: Link, title: "link", shortcut: keys("Mod+K"), run: (_editor, panel) => panel("link") },
  info("updated", "infoUpdated", "updatedAt"),
  info("creator", "infoCreator", "creator"),
  info("created", "infoCreated", "createdAt"),
  info("today", "infoToday", "today"),
  info("lastEditor", "infoLastEditor", "lastEditor")
]

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()

/** The items whose name or hint contains the query (accents and case ignored). */
export const slashItems = (query: string, facts: ArtifactFacts = {}, skip: readonly string[] = []): SlashItem[] => {
  const q = plain(query.trim())
  return SLASH_ITEMS.filter((item) => !skip.includes(item.id) && (!item.field || fieldText(item.field, facts) !== undefined) && plain(`${m(item.title)} ${m(`hint.${item.id}` as Key)} ${item.id}`).includes(q))
}

export const slashKey = new PluginKey("docSlash")

/** What draws the menu: the controller gets every state of the suggestion (`props` null when it ends). */
export interface SlashView {
  update: (props: SuggestionProps<SlashItem> | null, selected: number) => void
}

/** Draws the menu; `onActive` tells the controller the pointer moved onto a row. */
export type SlashViewFactory = (onActive: (index: number) => void) => SlashView

export interface SlashOptions {
  /** Opens the link or image form under the toolbar. */
  panel: (panel: Panel) => void
  /** The artifact's facts at the time of the insert (a ref read, so the menu never goes stale). */
  facts: () => ArtifactFacts
  view: SlashViewFactory
  /** Makes a data table for the document and puts its block at the caret. */
  dataTable: SlashActions["dataTable"]
  /** Items an editor without an artifact around it leaves out (image, embed, data table). */
  skip?: readonly string[]
}

export const SlashCommand = Extension.create<SlashOptions>({
  name: "slashCommand",
  addProseMirrorPlugins() {
    const { panel, facts, view: makeView, dataTable, skip } = this.options
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        pluginKey: slashKey,
        char: "/",
        allowedPrefixes: [" "], // plus the start of a block: "a/b" and URLs never open it
        // Not read-only, not while an IME composes, not in a code block or inline code.
        allow: ({ editor }) => editor.isEditable && !editor.view.composing && !editor.isActive("codeBlock") && !editor.isActive("code"),
        items: ({ query }) => slashItems(query, facts(), skip),
        command: ({ editor, range, props }: { editor: Editor; range: Range; props: SlashItem }) => {
          editor.chain().focus().deleteRange(range).run()
          props.run(editor, panel, { dataTable })
        },
        render: () => {
          let props: SuggestionProps<SlashItem> | null = null
          let at = 0
          const view = makeView((index) => {
            at = index
            show()
          })
          const show = () => view.update(props && props.items.length > 0 ? props : null, at)
          return {
            onStart: (next) => {
              props = next
              at = 0
              if (!next.loading) show() // the items come right after, in onUpdate
            },
            onUpdate: (next) => {
              props = settled(next, props)
              at = Math.min(at, Math.max(0, props.items.length - 1))
              show()
            },
            onExit: () => {
              props = null
              view.update(null, 0)
            },
            onKeyDown: ({ event }) => {
              if (!props || props.items.length === 0) return false
              if (event.key === "Enter") {
                const item = props.items[at]
                if (item) props.command(item)
                return true
              }
              const next = stepIndex(event.key, at, props.items.map((item) => item.id)) // Escape closes through the suggestion plugin itself
              if (next < 0) return false
              at = next
              show()
              return true
            }
          }
        }
      })
    ]
  }
})
