// The page document as the editor's tree and back (spec 036). The editor is Tiptap (ProseMirror); its JSON is the
// shape here. A page goes Markdown → document (markdown.ts) → this tree on open, and tree → document → canonical
// Markdown on save, so what the editor writes is what crates/zorel-markdown writes.
import { type Align, type Block, type Document, type Item, type Marks, type Run, noMarks, normalize, parse, run, tableMarkdown } from "./markdown"
import { colorOf, familyOf, type FieldKind, isFieldKind, safeImageUrl, sizeOf } from "./rich"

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
  if (marks.underline) out.push({ type: "underline" })
  if (marks.font) out.push({ type: "textStyle", attrs: { fontFamily: marks.font.family ?? null, fontSize: marks.font.size === undefined ? null : `${marks.font.size}px`, ...(marks.font.color ? { color: marks.font.color } : {}), ...(marks.font.background ? { backgroundColor: marks.font.background } : {}) } })
  return out
}

function inlineNodes(runs: Run[]): PMNode[] {
  const out: PMNode[] = []
  for (const each of runs) {
    if (each.image) {
      out.push({ type: "image", attrs: { src: each.image.url, alt: each.image.alt, title: each.image.title || null } })
      continue
    }
    if (each.field) {
      out.push({ type: "field", attrs: { kind: each.field } })
      continue
    }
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
const blocksOrEmpty = (blocks: Block[], rich: boolean): PMNode[] => (blocks.length ? blocks.map((each) => blockNode(each, rich)) : [{ type: "paragraph" }])

// A table cell holds one paragraph; the first row is the header.
const cellNode = (type: string, runs: Run[]): PMNode => ({ type, content: [withContent("paragraph", inlineNodes(runs))] })
const rowNode = (type: string, cells: Run[][]): PMNode => ({ type: "tableRow", content: cells.map((cell) => cellNode(type, cell)) })

function blockNode(block: Block, rich: boolean): PMNode {
  switch (block.kind) {
    case "paragraph":
      return withContent("paragraph", inlineNodes(block.runs))
    case "heading":
      return withContent("heading", inlineNodes(block.runs), { level: block.level, ...(block.id ? { id: block.id } : {}) })
    case "details":
      return { type: "details", content: [withContent("detailsSummary", inlineNodes(block.summary)), ...blocksOrEmpty(block.blocks, rich)] }
    case "quote":
      return { type: "blockquote", content: blocksOrEmpty(block.blocks, rich) }
    case "list":
      return {
        type: block.ordered ? "orderedList" : "bulletList",
        attrs: { ...(block.ordered ? { start: block.start } : {}), loose: block.loose },
        content: block.items.map((item) => ({ type: "listItem", attrs: { task: item.task }, content: blocksOrEmpty(item.blocks, rich) }))
      }
    case "code":
      return withContent("codeBlock", block.text === "" ? [] : [{ type: "text", text: block.text }], { language: block.info || null })
    case "rule":
      return { type: "horizontalRule" }
    case "embed":
      return { type: "embed", attrs: { ref: block.ref } }
    case "dataTable":
      return { type: "dataTable", attrs: { ref: block.ref } }
    case "table":
      if (rich) return { type: "table", attrs: { source: block.source, align: JSON.stringify(block.align ?? []) }, content: [rowNode("tableHeader", block.header), ...block.rows.map((row) => rowNode("tableCell", row))] }
      // a plain document keeps a table as its source
      return { type: "rawBlock", attrs: { data: JSON.stringify(block) } }
    case "raw":
      return { type: "rawBlock", attrs: { data: JSON.stringify(block) } }
  }
}

/** The editor's tree for a document (an empty page is one empty paragraph). `rich`: tables as editable nodes (artifact documents). */
export function toTree(document: Document, rich = false): PMNode {
  return { type: "doc", content: document.blocks.length ? document.blocks.map((each) => blockNode(each, rich)) : [{ type: "paragraph" }] }
}

// ---------- tree → document ----------

function marksOf(list: PMNode["marks"] = []): Marks {
  const marks = noMarks()
  for (const mark of list) {
    if (mark.type === "bold") marks.bold = true
    else if (mark.type === "italic") marks.italic = true
    else if (mark.type === "strike") marks.strike = true
    else if (mark.type === "code") marks.code = true
    else if (mark.type === "underline") marks.underline = true
    else if (mark.type === "textStyle") {
      const family = familyOf(String(mark.attrs?.fontFamily ?? ""))
      const size = sizeOf(String(mark.attrs?.fontSize ?? ""))
      const color = colorOf(mark.attrs?.color)
      const background = colorOf(mark.attrs?.backgroundColor)
      if (family || size || color || background) marks.font = { ...(family ? { family } : {}), ...(size ? { size } : {}), ...(color ? { color } : {}), ...(background ? { background } : {}) }
    } else if (mark.type === "link") marks.link = { url: String(mark.attrs?.href ?? ""), title: String(mark.attrs?.title ?? "") }
  }
  return marks
}

function runsOf(nodes: PMNode[] = []): Run[] {
  const out: Run[] = nodes.map((node) => {
    if (node.type === "hardBreak") return run("\n")
    // An image whose address a document may not carry is dropped (the editor schema refuses it too).
    if (node.type === "image") return { text: "", marks: noMarks(), verbatim: false, alt: null, ...(safeImageUrl(String(node.attrs?.src ?? "")) ? { image: { url: String(node.attrs?.src), alt: String(node.attrs?.alt ?? ""), title: String(node.attrs?.title ?? "") } } : {}) }
    if (node.type === "field") return { text: "", marks: noMarks(), verbatim: false, alt: null, ...(isFieldKind(String(node.attrs?.kind ?? "")) ? { field: String(node.attrs?.kind) as FieldKind } : {}) }
    if (node.type === "verbatim") return { text: String(node.attrs?.text ?? ""), marks: noMarks(), verbatim: true, alt: node.attrs?.alt === null || node.attrs?.alt === undefined ? null : String(node.attrs.alt) }
    return run(node.text ?? "", marksOf(node.marks))
  })
  return normalize(out)
}

function blockOf(node: PMNode): Block {
  switch (node.type) {
    case "heading":
      return { kind: "heading", level: Number(node.attrs?.level ?? 1), runs: runsOf(node.content), ...(typeof node.attrs?.id === "string" && node.attrs.id ? { id: node.attrs.id } : {}) }
    case "details": {
      const [summary, ...body] = node.content ?? []
      return { kind: "details", summary: runsOf(summary?.content), blocks: body.map(blockOf) }
    }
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
    case "embed":
      return { kind: "embed", ref: (node.attrs?.ref ?? {}) as Record<string, unknown> }
    case "dataTable":
      return { kind: "dataTable", ref: (node.attrs?.ref ?? {}) as Record<string, unknown> }
    case "table":
      return tableOf(node)
    case "rawBlock":
      return JSON.parse(String(node.attrs?.data)) as Block
    default:
      return { kind: "paragraph", runs: runsOf(node.content) }
  }
}

// JSON with sorted keys and no undefined, so equal cells compare equal whatever order their marks were set in.
const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, each: unknown) =>
    each && typeof each === "object" && !Array.isArray(each) ? Object.fromEntries(Object.entries(each).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : each
  )

// A table node's block. Its cells are read back as runs; when they equal the cells of the source it was opened from, the
// source is written as it was (an untouched table keeps its exact text), else the table is written canonically.
function tableOf(node: PMNode): Block {
  const rows = (node.content ?? []).map((row) => (row.content ?? []).map((cell) => runsOf(cell.content?.[0]?.content)))
  const [header = [], ...body] = rows
  const align = (JSON.parse(String(node.attrs?.align ?? "[]")) as Align[]).slice(0, Math.max(header.length, ...body.map((row) => row.length)))
  const original = typeof node.attrs?.source === "string" ? parse(node.attrs.source, { rich: true }).blocks[0] : undefined
  const same = original?.kind === "table" && stable([original.header, original.rows, original.align]) === stable([header, body, align])
  return { kind: "table", header, rows: body, align, source: same ? original.source : tableMarkdown(header, body, align) }
}

/** The document an editor's tree says. */
export function fromTree(tree: PMNode): Document {
  return { blocks: (tree.content ?? []).map(blockOf) }
}
