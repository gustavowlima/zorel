// The page editor's schema (spec 036): Tiptap's StarterKit for what Markdown says, plus what the Zorel pages keep that the
// kit does not know: the loose list, a task item, a link's title, code that may also be a link, and the Markdown the
// editor does not model (HTML, footnotes, tables, images), which stays as the source it was read from.
import { Extension, mergeAttributes, Node } from "@tiptap/core"
import Code from "@tiptap/extension-code"
import Link from "@tiptap/extension-link"
import { ListItem } from "@tiptap/extension-list-item"
import StarterKit from "@tiptap/starter-kit"
import { m } from "./messages"

// A list's looseness (blank lines between items) is part of what the page says, so it is kept on the list.
const Loose = Extension.create({
  name: "looseList",
  addGlobalAttributes() {
    return [{ types: ["bulletList", "orderedList"], attributes: { loose: { default: false, rendered: false } } }]
  }
})

/** An item holds any blocks (a heading may open it), and a task item carries its checkbox: true, false, or null for none. */
const Item = ListItem.extend({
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
      box.setAttribute("aria-label", m("taskDone"))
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

export const extensions = [
  StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] }, link: false, code: false, listItem: false, underline: false }),
  // Markdown allows a link around code, and bold around code: nothing excludes anything.
  Code.extend({ excludes: "" }),
  Link.extend({
    addAttributes() {
      return { ...this.parent?.(), title: { default: null } }
    }
  }).configure({ openOnClick: false, autolink: false }),
  Item,
  Loose,
  Verbatim,
  RawBlock
]
