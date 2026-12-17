// Reading: Markdown source to a Document (split from markdown.ts).
import type { Content, Definition, Nodes, PhrasingContent, Root, RootContent } from "mdast"
import remarkGfm from "remark-gfm"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { type FieldKind, fieldTokens, htmlTag, type HtmlTag, idOfComment, safeImageUrl } from "./rich"
import { foldDetails } from "./details"
import { dataTableOf, refOfComment } from "./embed"
import { type Align, type Block, type Document, type Item, type List, type Marks, type ParseOptions, type Run, noMarks, normalize, run } from "./markdown-model"

// ---------- reading ----------

const parser = unified().use(remarkParse).use(remarkGfm)
/** The Markdown tree with offsets, GFM included. */
const parseMarkdown = (text: string): Root => parser.parse(text)

const start = (node: Nodes) => node.position?.start.offset ?? 0
const end = (node: Nodes) => node.position?.end.offset ?? 0

/** Whether a source gap between two blocks holds a blank line (inside a quote a line of only the marker is blank). */
function hasBlankLine(gap: string): boolean {
  const lines = gap.split("\n")
  return lines.length >= 3 && lines.slice(1, -1).some((line) => line.trim().replace(/^>+/, "").trim() === "")
}

/** Removes the container markers (indentation, `>`) a kept span carries on its lines after the first. */
function dedent(text: string, nested: boolean): string {
  if (!nested) return text
  const [first = "", ...rest] = text.split("\n")
  return [first, ...rest.map((line) => line.replace(/^[ \t>]+/, ""))].join("\n")
}

/** Markdown → document. */
export function parse(source: string, options: ParseOptions = {}): Document {
  const { rich = false } = options
  const tree: Root = parseMarkdown(source)
  const definitions = new Map<string, Definition>()
  const collect = (node: Nodes) => {
    if (node.type === "definition") definitions.set(node.identifier, node)
    if ("children" in node) (node.children as Nodes[]).forEach(collect)
  }
  collect(tree)
  const slice = (node: Nodes) => source.slice(start(node), end(node)).trimEnd()

  const inline = (nodes: PhrasingContent[], marks: Marks, out: Run[]) => {
    const pairs = rich ? htmlPairs(nodes) : new Map<number, number>()
    for (let at = 0; at < nodes.length; at++) {
      const node = nodes[at]!
      const close = pairs.get(at)
      if (close !== undefined) {
        const tag = htmlTag((node as { value: string }).value)!
        inline(nodes.slice(at + 1, close), withTag(marks, tag), out)
        at = close
        continue
      }
      switch (node.type) {
        case "text": {
          // A soft line break reads as a space, as it renders; the space carries no marks.
          const plain = (value: string) =>
            value.split("\n").forEach((part, index) => {
              if (index > 0) out.push(run(" "))
              out.push(run(part, marks))
            })
          if (!rich || !node.value.includes("{{")) {
            plain(node.value)
            break
          }
          // A field token in the source (`{{updatedAt}}`) is a field; one whose first brace is escaped (`\{{updatedAt}}`) is text.
          const raw = slice(node)
          const escapes = raw !== node.value
          const unescapeText = (text: string) => (escapes ? text.replace(/\\([!-/:-@[-`{-~])/g, "$1") : text)
          const source = escapes ? raw : node.value
          let last = 0
          for (const hit of source.matchAll(fieldTokens())) {
            const at = hit.index!
            plain(unescapeText(source.slice(last, at)))
            if (hit[1]) plain(unescapeText(hit[0]).replace(/^\\/, "")) // an escaped literal
            else out.push({ text: "", marks: noMarks(), verbatim: false, alt: null, field: hit[2] as FieldKind })
            last = at + hit[0].length
          }
          plain(unescapeText(source.slice(last)))
          break
        }
        case "emphasis":
          inline(node.children, { ...marks, italic: true }, out)
          break
        case "strong":
          inline(node.children, { ...marks, bold: true }, out)
          break
        case "delete":
          inline(node.children, { ...marks, strike: true }, out)
          break
        case "inlineCode":
          out.push(run(node.value, { ...marks, code: true }))
          break
        case "link":
          inline(node.children, { ...marks, link: { url: node.url, title: node.title ?? "" } }, out)
          break
        case "linkReference": {
          const target = definitions.get(node.identifier)
          if (target) inline(node.children, { ...marks, link: { url: target.url, title: target.title ?? "" } }, out)
          else out.push(run(slice(node)))
          break
        }
        case "break":
          out.push(run("\n"))
          break
        case "image":
          if (rich && safeImageUrl(node.url)) out.push({ text: "", marks: noMarks(), verbatim: false, alt: null, image: { url: node.url, alt: node.alt ?? "", title: node.title ?? "" } })
          else out.push({ text: slice(node), marks: noMarks(), verbatim: true, alt: node.alt ?? "" })
          break
        case "imageReference":
          out.push({ text: slice(node), marks: noMarks(), verbatim: true, alt: node.alt ?? "" })
          break
        default:
          // Inline HTML and footnote references have no editor form: kept as written.
          out.push({ text: slice(node), marks: noMarks(), verbatim: true, alt: null })
      }
    }
  }
  const runs = (nodes: PhrasingContent[]): Run[] => {
    const out: Run[] = []
    inline(nodes, noMarks(), out)
    return normalize(out)
  }

  // The blocks of a container, and whether a blank line separated two of them.
  const blocks = (nodes: Content[], nested: boolean): { blocks: Block[]; loose: boolean } => {
    const out: Block[] = []
    let loose = false
    let previous: Content | undefined
    for (const node of nodes) {
      if (node.type === "definition") continue
      if (previous && hasBlankLine(source.slice(Math.min(end(previous), start(node)), start(node)))) loose = true
      previous = node
      out.push(block(node, nested))
    }
    return { blocks: rich && !nested ? foldDetails(out, (text) => runs(((parseMarkdown(text).children[0] as { children?: PhrasingContent[] } | undefined)?.children ?? []))) : out, loose }
  }

  // A heading's trailing `<!--zid:…-->` comment is its stable id (rich only: a plain page keeps the comment as source).
  const headingBlock = (level: number, children: PhrasingContent[]): Block => {
    const last = children[children.length - 1]
    const id = rich && last?.type === "html" ? idOfComment(last.value) : undefined
    if (!id) return { kind: "heading", level, runs: runs(children) }
    const body = runs(children.slice(0, -1))
    const tail = body[body.length - 1]
    if (tail && !tail.verbatim && !tail.image && !tail.field) tail.text = tail.text.replace(/ +$/, "")
    return { kind: "heading", level, runs: normalize(body.filter((each) => each.text !== "" || each.image || each.field)), id }
  }

  const block = (node: Content | RootContent, nested: boolean): Block => {
    switch (node.type) {
      case "paragraph":
        return { kind: "paragraph", runs: runs(node.children) }
      case "heading":
        return headingBlock(node.depth, node.children)
      case "blockquote":
        return { kind: "quote", blocks: blocks(node.children, true).blocks }
      case "list": {
        let loose = false
        let previous: Content | undefined
        const items: Item[] = node.children.map((item) => {
          const inner = blocks(item.children, true)
          if (previous && hasBlankLine(source.slice(Math.min(end(previous), start(item)), start(item)))) loose = true
          if (inner.loose) loose = true
          previous = item
          return { task: item.checked ?? null, blocks: inner.blocks }
        })
        return { kind: "list", ordered: node.ordered ?? false, start: node.start ?? 1, loose, items }
      }
      case "code":
        return { kind: "code", info: [node.lang, node.meta].filter(Boolean).join(" ").trim(), text: node.value }
      case "thematicBreak":
        return { kind: "rule" }
      case "table": {
        const [head, ...body] = node.children
        const cells = (row: typeof head) => (row?.children ?? []).map((cell) => runs(cell.children))
        return { kind: "table", header: cells(head), rows: body.map(cells), source: dedent(slice(node), nested), ...(rich ? { align: (node.align ?? []).map((each) => each ?? null) } : {}) }
      }
      default: {
        // An embed comment (rich only) is a reference; any other HTML and footnote definitions are kept as written.
        const ref = rich && node.type === "html" ? refOfComment(node.value) : undefined
        if (ref) return dataTableOf(ref) ?? { kind: "embed", ref }
        return { kind: "raw", source: dedent(slice(node), nested) }
      }
    }
  }

  return { blocks: blocks(tree.children, false).blocks }
}

// The matched `<u>…</u>` and `<span style>…</span>` tags among sibling nodes: open index → close index. A tag with no
// partner (or crossing another) is not paired, so it stays source text.
function htmlPairs(nodes: PhrasingContent[]): Map<number, number> {
  const pairs = new Map<number, number>()
  const open: Array<{ at: number; tag: HtmlTag }> = []
  nodes.forEach((node, at) => {
    const tag = node.type === "html" ? htmlTag(node.value) : null
    if (!tag) return
    if (!tag.close) open.push({ at, tag })
    else if (open[open.length - 1]?.tag.name === tag.name) pairs.set(open.pop()!.at, at)
  })
  return pairs
}

const withTag = (marks: Marks, tag: HtmlTag): Marks => (tag.name === "u" ? { ...marks, underline: true } : { ...marks, font: { ...marks.font, ...tag.font } })
