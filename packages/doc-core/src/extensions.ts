// The page editor's schema (spec 036): Tiptap's StarterKit for what Markdown says, plus what the Zorel pages keep that the
// kit does not know: the loose list, a task item, a link's title, code that may also be a link, and the Markdown the
// editor does not model (HTML, footnotes, tables, images), which stays as the source it was read from.
import { Extension, mergeAttributes, Node } from "@tiptap/core"
import Code from "@tiptap/extension-code"
import Link from "@tiptap/extension-link"
import { ListItem } from "@tiptap/extension-list-item"
import Image from "@tiptap/extension-image"
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table"
import { FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style"
import StarterKit from "@tiptap/starter-kit"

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
 * What an artifact document adds (rich mode): underline, font family and size (marks that Markdown writes as inline HTML,
 * rich.ts), an editable table that remembers the source it was read from (an untouched table is written as it was), and an
 * inline image (Markdown `![alt](url)`, https or a relative artifact path).
 */
const richExtensions = () => [
  TextStyle,
  FontFamily,
  FontSize,
  Table.extend({
    addAttributes() {
      return { ...this.parent?.(), source: { default: null, rendered: false }, align: { default: "[]", rendered: false } }
    }
  }),
  TableRow,
  // A Markdown cell is one line of inline content.
  TableHeader.extend({ content: "paragraph" }),
  TableCell.extend({ content: "paragraph" }),
  Image.configure({ inline: true, allowBase64: false })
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
  }).configure({ openOnClick: false, autolink: false }),
  taskItem(taskLabel),
  Loose,
  Verbatim,
  RawBlock,
  ...(options.rich ? richExtensions() : [])
]
