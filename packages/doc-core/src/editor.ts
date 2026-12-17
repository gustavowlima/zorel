// What the page editor does with Markdown at its edges: opening a page, saving it, and the clipboard (spec 036).
import type { Editor } from "@tiptap/core"
import { Fragment, Slice } from "@tiptap/pm/model"
import type { EditorView } from "@tiptap/pm/view"
import { parse, write } from "./markdown"
import { fromTree, type PMNode, toTree } from "./prose"

/** The tree a page opens with (`rich`: an artifact document, with editable tables and images). */
export const treeOf = (markdown: string, rich = false): PMNode => toTree(parse(markdown, { rich }), rich)

/** The canonical Markdown an editor says (what Save sends). */
export const markdownOf = (editor: Pick<Editor, "getJSON">): string => write(fromTree(editor.getJSON() as PMNode))

const slice = (view: EditorView, blocks: PMNode[]) => Slice.maxOpen(Fragment.fromArray(blocks.map((node) => view.state.schema.nodeFromJSON(node))))

const INLINE = new Set(["text", "hardBreak", "verbatim", "image"])

/** Pasting reads Markdown (as the page would), unless a plain paste is asked for: then the characters stay as typed. */
export function clipboardTextParser(text: string, _context: unknown, plain: boolean, view: EditorView): Slice {
  if (plain) return slice(view, text.split(/\r?\n/).map((line): PMNode => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" })))
  // An editor whose schema has tables is an artifact document: it reads the text as one.
  const rich = "table" in view.state.schema.nodes
  return slice(view, treeOf(text, rich).content ?? [])
}

/** Copying puts canonical Markdown on the clipboard. */
export function clipboardTextSerializer(copied: Slice): string {
  const nodes = copied.content.toJSON() as PMNode[]
  const blocks = nodes.length && INLINE.has(nodes[0]!.type) ? [{ type: "paragraph", content: nodes }] : nodes
  return write(fromTree({ type: "doc", content: blocks })).trimEnd()
}
