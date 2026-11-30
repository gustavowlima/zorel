// The page document as the editor's tree and back (spec 036). The editor is Tiptap (ProseMirror); its JSON is the
// shape here. A page goes Markdown → document (markdown.ts) → this tree on open, and tree → document → canonical
// Markdown on save, so what the editor writes is what crates/zorel-markdown writes.
import { type Block, type Document, type Item, type Marks, type Run, noMarks, normalize, run } from "./markdown"

export interface PMNode {
  type: string
  attrs?: Record<string, unknown>
  content?: PMNode[]
  text?: string
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
}

// ---------- document → tree ----------

function markList(marks: Marks): NonNullable<PMNode["marks"]> {
  const out: NonNullable<PMNode["marks"]> = []
  if (marks.link) out.push({ type: "link", attrs: { href: marks.link.url, title: marks.link.title || null } })
  if (marks.bold) out.push({ type: "bold" })
  if (marks.italic) out.push({ type: "italic" })
  if (marks.strike) out.push({ type: "strike" })
  if (marks.code) out.push({ type: "code" })
  return out
}

function inlineNodes(runs: Run[]): PMNode[] {
  const out: PMNode[] = []
  for (const each of runs) {
    if (each.verbatim) {
      out.push({ type: "verbatim", attrs: { text: each.text, alt: each.alt } })
      continue
    }
    // A line break is a node of its own, so a run is cut at each one.
    each.text.split("\n").forEach((part, index) => {
      if (index > 0) out.push({ type: "hardBreak" })
      if (part !== "") out.push({ type: "text", text: part, ...(markList(each.marks).length ? { marks: markList(each.marks) } : {}) })
    })
  }
  return out
}

const withContent = (type: string, content: PMNode[], attrs?: PMNode["attrs"]): PMNode => ({
  type,
  ...(attrs ? { attrs } : {}),
  ...(content.length ? { content } : {})
})

// A quote or an item needs a block inside it: an empty one holds an empty paragraph.
const blocksOrEmpty = (blocks: Block[]): PMNode[] => (blocks.length ? blocks.map(blockNode) : [{ type: "paragraph" }])

function blockNode(block: Block): PMNode {
  switch (block.kind) {
    case "paragraph":
      return withContent("paragraph", inlineNodes(block.runs))
    case "heading":
      return withContent("heading", inlineNodes(block.runs), { level: block.level })
    case "quote":
      return { type: "blockquote", content: blocksOrEmpty(block.blocks) }
    case "list":
      return {
        type: block.ordered ? "orderedList" : "bulletList",
        attrs: { ...(block.ordered ? { start: block.start } : {}), loose: block.loose },
        content: block.items.map((item) => ({ type: "listItem", attrs: { task: item.task }, content: blocksOrEmpty(item.blocks) }))
      }
    case "code":
      return withContent("codeBlock", block.text === "" ? [] : [{ type: "text", text: block.text }], { language: block.info || null })
    case "rule":
      return { type: "horizontalRule" }
    case "table":
    case "raw":
      return { type: "rawBlock", attrs: { data: JSON.stringify(block) } }
  }
}

/** The editor's tree for a document (an empty page is one empty paragraph). */
export function toTree(document: Document): PMNode {
  return { type: "doc", content: document.blocks.length ? document.blocks.map(blockNode) : [{ type: "paragraph" }] }
}

// ---------- tree → document ----------

function marksOf(list: PMNode["marks"] = []): Marks {
  const marks = noMarks()
  for (const mark of list) {
    if (mark.type === "bold") marks.bold = true
    else if (mark.type === "italic") marks.italic = true
    else if (mark.type === "strike") marks.strike = true
    else if (mark.type === "code") marks.code = true
    else if (mark.type === "link") marks.link = { url: String(mark.attrs?.href ?? ""), title: String(mark.attrs?.title ?? "") }
  }
  return marks
}

function runsOf(nodes: PMNode[] = []): Run[] {
  const out: Run[] = nodes.map((node) => {
    if (node.type === "hardBreak") return run("\n")
    if (node.type === "verbatim") return { text: String(node.attrs?.text ?? ""), marks: noMarks(), verbatim: true, alt: node.attrs?.alt === null || node.attrs?.alt === undefined ? null : String(node.attrs.alt) }
    return run(node.text ?? "", marksOf(node.marks))
  })
  return normalize(out)
}

function blockOf(node: PMNode): Block {
  switch (node.type) {
    case "heading":
      return { kind: "heading", level: Number(node.attrs?.level ?? 1), runs: runsOf(node.content) }
    case "blockquote":
      return { kind: "quote", blocks: (node.content ?? []).map(blockOf) }
    case "bulletList":
    case "orderedList":
      return {
        kind: "list",
        ordered: node.type === "orderedList",
        start: node.type === "orderedList" ? Number(node.attrs?.start ?? 1) : 1,
        loose: node.attrs?.loose === true,
        items: (node.content ?? []).map((item): Item => ({ task: typeof item.attrs?.task === "boolean" ? item.attrs.task : null, blocks: (item.content ?? []).map(blockOf) }))
      }
    case "codeBlock":
      return { kind: "code", info: String(node.attrs?.language ?? ""), text: (node.content ?? []).map((child) => child.text ?? "").join("") }
    case "horizontalRule":
      return { kind: "rule" }
    case "rawBlock":
      return JSON.parse(String(node.attrs?.data)) as Block
    default:
      return { kind: "paragraph", runs: runsOf(node.content) }
  }
}

/** The document an editor's tree says. */
export function fromTree(tree: PMNode): Document {
  return { blocks: (tree.content ?? []).map(blockOf) }
}
