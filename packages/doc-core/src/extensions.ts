// The page editor's schema (spec 036): Tiptap's StarterKit for what Markdown says, plus what the Zorel pages keep that the
// kit does not know: the loose list, a task item, a link's title, code that may also be a link, and the Markdown the
// editor does not model (HTML, footnotes, tables, images), which stays as the source it was read from.
import { Extension, InputRule, mergeAttributes, Node } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import Code from "@tiptap/extension-code"
import Link from "@tiptap/extension-link"
import { ListItem } from "@tiptap/extension-list-item"
import Image from "@tiptap/extension-image"
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table"
import { BackgroundColor, Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style"
import StarterKit from "@tiptap/starter-kit"
import { ID_TYPES, newBlockId } from "./block-ids"
import { isBlockId, isFieldKind } from "./rich"

// A list's looseness (blank lines between items) is part of what the page says, so it is kept on the list.
const Loose = Extension.create({
  name: "looseList",
  addGlobalAttributes() {
    return [{ types: ["bulletList", "orderedList"], attributes: { loose: { default: false, rendered: false } } }]
  }
})

/** An item holds any blocks (a heading may open it), and a task item carries its checkbox: true, false, or null for none. */
const taskItem = (taskLabel: () => string) => ListItem.extend({
  content: "block+",
  addAttributes() {
    return { task: { default: null, rendered: false } }
  },
  // "[ ] " or "[x] " at the start of an empty-so-far paragraph turns it into a checklist item (as GitHub's Markdown writes it).
  addInputRules() {
    return [
      new InputRule({
        find: /^\s*\[( |x|X)?\]\s$/,
        handler: ({ state, range, match, chain }) => {
          if (state.selection.$from.parent.type.name !== "paragraph") return null
          const done = match[1]?.toLowerCase() === "x"
          chain().deleteRange(range).command(({ commands, editor }) => (editor.isActive("bulletList") ? true : commands.toggleBulletList())).updateAttributes("listItem", { task: done }).run()
        }
      })
    ]
  },
  addNodeView() {
    return ({ node: first, editor, getPos }) => {
      const dom = document.createElement("li")
      if (first.attrs.task === null) {
        // An item whose kind changes is drawn again.
        return { dom, contentDOM: dom, update: (next) => next.type === first.type && next.attrs.task === null }
      }
      dom.className = "mem-task"
      const box = document.createElement("input")
      box.type = "checkbox"
      box.checked = first.attrs.task === true
      box.contentEditable = "false"
      box.setAttribute("aria-label", taskLabel())
      let current = first
      box.addEventListener("change", () => {
        const at = getPos()
        if (at !== undefined) editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { ...current.attrs, task: box.checked }))
      })
      const contentDOM = document.createElement("div")
      dom.append(box, contentDOM)
      return {
        dom,
        contentDOM,
        update: (next) => {
          if (next.type !== current.type || next.attrs.task === null) return false
          current = next
          box.checked = next.attrs.task === true
          return true
        }
      }
    }
  }
})

/** Inline Markdown kept as written (an image, inline HTML, a footnote reference): one atom that shows what a reader sees. */
const Verbatim = Node.create({
  name: "verbatim",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes() {
    return { text: { default: "" }, alt: { default: null } }
  },
  parseHTML() {
    return [{ tag: "span[data-verbatim]" }]
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-verbatim": "", class: "mem-verbatim", title: String(node.attrs.text) }), String(node.attrs.alt ?? node.attrs.text)]
  }
})

/** A block the editor does not model (HTML, a footnote definition, a table): its JSON, drawn as its source and written back as it is. */
const RawBlock = Node.create({
  name: "rawBlock",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return { data: { default: "{}", rendered: false } }
  },
  parseHTML() {
    return [{ tag: "pre[data-raw]" }]
  },
  renderHTML({ node }) {
    const source = (JSON.parse(String(node.attrs.data)) as { source?: string }).source ?? ""
    return ["pre", { "data-raw": "", class: "mem-raw" }, source]
  }
})

/**
 * What an artifact document adds (rich mode): underline, font family and size, text colour and highlight (marks that Markdown writes as inline HTML,
 * rich.ts), an editable table that remembers the source it was read from (an untouched table is written as it was), and an
 * inline image (Markdown `![alt](url)`, https or a relative artifact path).
 */
/** A live field (`{{updatedAt}}`): an inline atom whose text the editor computes; the schema only keeps the kind. */
const FieldNode = Node.create({
  name: "field",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { kind: { default: "today", parseHTML: (el) => (isFieldKind(el.getAttribute("data-field") ?? "") ? el.getAttribute("data-field") : "today"), renderHTML: (attrs) => ({ "data-field": attrs.kind }) } }
  },
  parseHTML: () => [{ tag: "span[data-field]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", { class: "zr-field", ...HTMLAttributes }]
})

/** The id a heading and a collapsible section carry (`data-bid` in the DOM, so a link can find it). */
const idAttribute = { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-bid"), renderHTML: (attrs: Record<string, unknown>) => (attrs.id ? { "data-bid": String(attrs.id) } : {}) }
const ids = new PluginKey("blockIds")

/**
 * Gives a block an id when it has none or repeats one (a split heading, a paste). Only the client that made the change
 * does it: a change that arrives from another client is left as it came, so two clients never race to name the same block.
 */
const BlockIds = Extension.create({
  name: "blockIds",
  addGlobalAttributes: () => [{ types: [...ID_TYPES], attributes: { id: idAttribute } }],
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: ids,
        appendTransaction: (transactions, _before, state) => {
          if (!this.editor?.isEditable || !transactions.some((tr) => tr.docChanged && !tr.getMeta("y-sync$"))) return null
          const seen = new Set<string>()
          const tr = state.tr
          state.doc.descendants((node, pos) => {
            if (!(ID_TYPES as readonly string[]).includes(node.type.name)) return
            const id = node.attrs.id as string | null
            if (id && isBlockId(id) && !seen.has(id)) return void seen.add(id)
            let next = newBlockId()
            while (seen.has(next)) next = newBlockId()
            seen.add(next)
            tr.setNodeAttribute(pos, "id", next)
          })
          return tr.docChanged ? tr : null
        }
      })
    ]
  }
})

/** A collapsible section: a summary line and the blocks that open and close under it. Open or closed is per person, not stored. */
const Details = Node.create({
  name: "details",
  group: "block",
  content: "detailsSummary block+",
  defining: true,
  parseHTML: () => [{ tag: "div[data-details]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-details": "", class: "zr-details" }), 0]
})
const DetailsSummary = Node.create({
  name: "detailsSummary",
  content: "inline*",
  defining: true,
  parseHTML: () => [{ tag: "div[data-details-summary]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-details-summary": "", class: "zr-details-summary" }), 0]
})

/** A block atom holding only a reference (`ref`); the web draws it. `embed` = a card of any artifact; `dataTable` = a `table` artifact shown inline. */
const refBlock = (name: string, marker: string, cls: string, draggable = true) => Node.create({
  name,
  group: "block",
  atom: true,
  selectable: true,
  draggable,
  addAttributes() {
    return {
      ref: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          try {
            return JSON.parse(el.getAttribute("data-ref") ?? "null")
          } catch {
            return null
          }
        },
        renderHTML: (attrs: Record<string, unknown>) => ({ "data-ref": JSON.stringify(attrs.ref ?? null) })
      }
    }
  },
  parseHTML: () => [{ tag: `div[${marker}]` }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { [marker]: "", class: cls })]
})
const Embed = refBlock("embed", "data-embed", "zr-embed")
// Not draggable by itself: its inside is an editor (text selection and column drags must not pick the block up); the gutter grip moves it.
const DataTable = refBlock("dataTable", "data-datatable", "zr-datatable", false)

const richExtensions = () => [
  BlockIds,
  Embed,
  DataTable,
  Details,
  DetailsSummary,
  TextStyle,
  FontFamily,
  FontSize,
  Color,
  BackgroundColor,
  Table.extend({
    addAttributes() {
      return { ...this.parent?.(), source: { default: null, rendered: false }, align: { default: "[]", rendered: false } }
    }
  }),
  TableRow,
  // A Markdown cell is one line of inline content.
  TableHeader.extend({ content: "paragraph" }),
  TableCell.extend({ content: "paragraph" }),
  Image.configure({ inline: true, allowBase64: false }),
  FieldNode
]

/**
 * The schema's extensions; the caller gives the (localised) label of a task checkbox, the package knows no language.
 * `rich` is for artifact documents; the memory pages keep the plain schema (tables and images stay as source).
 */
export const createExtensions = (taskLabel: () => string = () => "Done", options: { rich?: boolean } = {}) => [
  StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] }, link: false, code: false, listItem: false, underline: options.rich ? {} : false }),
  // Markdown allows a link around code, and bold around code: nothing excludes anything.
  Code.extend({ excludes: "" }),
  Link.extend({
    addAttributes() {
      return { ...this.parent?.(), title: { default: null } }
    }
  }).configure({ openOnClick: false, autolink: false, protocols: ["zorel"] }),
  taskItem(taskLabel),
  Loose,
  Verbatim,
  RawBlock,
  ...(options.rich ? richExtensions() : [])
]
