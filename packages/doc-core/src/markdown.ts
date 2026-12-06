// A page's Markdown as a document and back (spec 036; the port of crates/zorel-markdown model, parse and write). The
// editor edits a ProseMirror tree (prose.ts); this module is what makes the text that goes in and out canonical: a page
// read and written again keeps what it says, and the written text is a fixed point (the Rust round trip tests,
// markdown.test.ts). What the editor does not model (HTML, footnotes, tables) is kept as the source it was read from
// (`raw` blocks and `verbatim` runs), so saving a page never drops any of it.
import type { Content, Definition, Nodes, PhrasingContent, Root, RootContent } from "mdast"
import remarkGfm from "remark-gfm"
import remarkParse from "remark-parse"
import { unified } from "unified"
import { htmlTag, type HtmlTag, safeImageUrl, spanOpen } from "./rich"

export interface Link {
  url: string
  /** Empty when the link has none. */
  title: string
}

export interface Marks {
  bold: boolean
  italic: boolean
  strike: boolean
  code: boolean
  link: Link | null
  /** Rich documents only (rich.ts): not part of Markdown, kept as inline HTML. Absent for a plain run. */
  underline?: boolean
  font?: Font
}

export interface Font {
  family?: string
  size?: number
}

/** A Markdown image kept editable (rich reading only); without it an image is a verbatim run. */
export interface Image {
  url: string
  alt: string
  title: string
}

/** A run of inline text with one set of marks. */
export interface Run {
  text: string
  marks: Marks
  /** Source Markdown kept as it was read (an image, inline HTML, a footnote reference): written back as it is. */
  verbatim: boolean
  /** An image's alt text: what a reader sees in place of the image. null for every other run. */
  alt: string | null
  image?: Image
}

export interface Item {
  /** A task item's checkbox; null for a plain item. */
  task: boolean | null
  blocks: Block[]
}

export interface List {
  ordered: boolean
  start: number
  /** Whether blank lines separate the items (or two blocks of one item). */
  loose: boolean
  items: Item[]
}

export type Block =
  | { kind: "paragraph"; runs: Run[] }
  | { kind: "heading"; level: number; runs: Run[] }
  | { kind: "quote"; blocks: Block[] }
  | ({ kind: "list" } & List)
  | { kind: "code"; info: string; text: string }
  | { kind: "rule" }
  /** A table: the cells are read, the source is what is drawn and written back. */
  | { kind: "table"; header: Run[][]; rows: Run[][][]; source: string; align?: Align[] }
  /** Markdown the editor does not model (an HTML block, a footnote definition), kept as it was written. */
  | { kind: "raw"; source: string }

/** A GFM column's alignment; null when the delimiter row sets none. */
export type Align = "left" | "right" | "center" | null

/** `rich`: read what an artifact document keeps (editable tables and images, underline and font as inline HTML). */
export interface ParseOptions {
  rich?: boolean
}

export interface Document {
  blocks: Block[]
}

export const noMarks = (): Marks => ({ bold: false, italic: false, strike: false, code: false, link: null })
export const run = (text: string, marks: Marks = noMarks()): Run => ({ text, marks, verbatim: false, alt: null })

const sameLink = (a: Link | null, b: Link | null) => (a === null || b === null ? a === b : a.url === b.url && a.title === b.title)
const sameFont = (a: Font | undefined, b: Font | undefined) => a?.family === b?.family && a?.size === b?.size
const sameMarks = (a: Marks, b: Marks) =>
  a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.code === b.code && sameLink(a.link, b.link) && !a.underline === !b.underline && sameFont(a.font, b.font)
const isPlain = (marks: Marks) => sameMarks(marks, noMarks())

/** Merges neighbours with equal marks and drops empty runs, so that equal text has one shape. */
export function normalize(runs: Run[]): Run[] {
  const merged: Run[] = []
  for (const each of runs) {
    if (each.text === "" && !each.image) continue
    const last = merged[merged.length - 1]
    if (last && !last.verbatim && !each.verbatim && !last.image && !each.image && sameMarks(last.marks, each.marks)) last.text += each.text
    else merged.push({ ...each, marks: { ...each.marks } })
  }
  return merged
}

/** The plain text of a text block (a paragraph, a heading or a code block); null for the others. */
function blockText(block: Block): string | null {
  if (block.kind === "paragraph" || block.kind === "heading") return block.runs.map((each) => each.text).join("")
  return block.kind === "code" ? block.text : null
}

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
        case "text":
          // A soft line break reads as a space, as it renders; the space carries no marks.
          node.value.split("\n").forEach((part, index) => {
            if (index > 0) out.push(run(" "))
            out.push(run(part, marks))
          })
          break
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
    return { blocks: out, loose }
  }

  const block = (node: Content | RootContent, nested: boolean): Block => {
    switch (node.type) {
      case "paragraph":
        return { kind: "paragraph", runs: runs(node.children) }
      case "heading":
        return { kind: "heading", level: node.depth, runs: runs(node.children) }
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
      default:
        // HTML and footnote definitions: kept as written.
        return { kind: "raw", source: dedent(slice(node), nested) }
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

// ---------- writing ----------

type Place = "top" | "nested"

const MARKERS = ["*", "_", "~", "`"]
const isWord = (c: string) => /[\p{L}\p{N}]/u.test(c)
const isPunct = (c: string) => !isWord(c) && !/\s/u.test(c)
const firstChar = (text: string | undefined) => (text ? Array.from(text.slice(0, 2))[0] : undefined)
const lastChar = (text: string) => (text ? Array.from(text.slice(-2)).pop() : undefined)

/** The Markdown of a document: blocks separated by blank lines, one final newline (empty for an empty page). */
export function write(document: Document): string {
  const text = writeBlocks(document.blocks, "top", true)
  return text === "" ? "" : `${text}\n`
}

// Joins blocks with the separator their neighbours need; a tight list writes its blocks one line apart where Markdown
// keeps them apart without a blank line.
function writeBlocks(list: Block[], place: Place, loose: boolean): string {
  let out = ""
  let previous: Block | undefined
  for (const each of list) {
    const text = blockMarkdown(each, place)
    if (text === "") continue // an empty paragraph has no Markdown: blank lines separate anyway
    if (previous) out += loose || !tightAfter(previous, each) ? "\n\n" : "\n"
    out += text
    previous = each
  }
  return out
}

// Whether `next` can start on the line after `prev` in a tight list item without changing its meaning.
function tightAfter(prev: Block, next: Block): boolean {
  switch (prev.kind) {
    case "heading":
    case "code":
    case "rule":
      return true
    case "paragraph":
      if (next.kind === "heading" || next.kind === "code" || next.kind === "quote" || next.kind === "rule") return true
      // A numbered list interrupts a paragraph only when it starts at 1.
      if (next.kind === "list") return !next.ordered || next.start === 1
      return false
    default:
      return false
  }
}

function blockMarkdown(block: Block, place: Place): string {
  switch (block.kind) {
    case "paragraph":
      return closeLine(inlineMarkdown(block.runs, true))
    case "heading":
      return headingMarkdown(block.level, block.runs)
    case "quote": {
      const body = writeBlocks(block.blocks, "nested", true)
      return body === "" ? ">" : prefixLines(body, () => "> ", ">")
    }
    case "list":
      return listMarkdown(block)
    case "code":
      return codeMarkdown(block.info, block.text)
    case "rule":
      return place === "top" ? "---" : "***"
    case "raw":
      return block.source
    case "table":
      return block.source
  }
}

// Spaces at the start of a heading's text are dropped by the reader (they follow the marker): a character reference.
const openLine = (text: string) => {
  const spaces = text.length - text.replace(/^ +/, "").length
  return "&#32;".repeat(spaces) + text.slice(spaces)
}

// Spaces at the end of a block are dropped by the reader: a character reference.
const closeLine = (text: string) => {
  const spaces = text.length - text.replace(/ +$/, "").length
  return text.slice(0, text.length - spaces) + "&#32;".repeat(spaces)
}

function headingMarkdown(level: number, runs: Run[]): string {
  const marker = "#".repeat(Math.min(6, Math.max(1, level)))
  let text = closeLine(openLine(inlineMarkdown(runs, false)))
  if (text === "") return marker
  // A closing run of `#` would end the heading early: escape the last one.
  if (text.endsWith("#")) text = `${text.slice(0, -1)}\\#`
  return `${marker} ${text}`
}

// A list is written loose when it is loose or when one of its items needs a blank line between two blocks: read back,
// that blank line makes the list loose, so writing it loose from the start keeps the text the same on every round.
function listMarkdown(list: List): string {
  const loose = list.loose || list.items.some((item) => needsBlankLine(item.blocks))
  return list.items.map((item, index) => itemMarkdown(list, index, item, loose)).join(loose ? "\n\n" : "\n")
}

function needsBlankLine(blocks: Block[]): boolean {
  const texts = blocks.filter((block) => {
    const text = blockText(block)
    return text === null || text !== ""
  })
  return texts.some((each, index) => index > 0 && !tightAfter(texts[index - 1]!, each))
}

function itemMarkdown(list: List, index: number, item: Item, loose: boolean): string {
  const marker = list.ordered ? `${list.start + index}. ` : "- "
  const task = item.task === true ? "[x] " : item.task === false ? "[ ] " : ""
  const body = writeBlocks(item.blocks, "nested", loose)
  const first = `${marker}${task}`
  if (body === "") return first.trimEnd()
  const indent = " ".repeat(marker.length)
  return prefixLines(body, (firstLine) => (firstLine ? first : indent), "")
}

// A prefix on every line: `prefix(true)` for the first, `prefix(false)` for the others, `blank` on an empty line (a
// quote keeps `>` there, a list item leaves it empty).
function prefixLines(text: string, prefix: (first: boolean) => string, blank: string): string {
  return text
    .split("\n")
    .map((line, index) => (line === "" ? blank : prefix(index === 0) + line))
    .join("\n")
}

const longestRun = (text: string, marker: string) => Math.max(0, ...(text.match(new RegExp(`${marker === "`" ? "`" : "~"}+`, "g")) ?? []).map((m) => m.length))

// A fenced block: the fence is longer than any run of its marker inside the text, so the text cannot close it.
function codeMarkdown(info: string, text: string): string {
  const marker = info.includes("`") ? "~" : "`"
  const fence = marker.repeat(Math.max(3, longestRun(text, marker) + 1))
  return text === "" ? `${fence}${info}\n${fence}` : `${fence}${info}\n${text}\n${fence}`
}

// The inline Markdown of runs. `paragraph` is true when the text starts a block (a line may need escaping as a marker).
function inlineMarkdown(runs: Run[], paragraph: boolean): string {
  let out = ""
  let lineStart = paragraph
  runs.forEach((each, index) => {
    if (each.image) {
      out += imageMarkdown(each.image)
      lineStart = false
      return
    }
    if (each.verbatim) {
      out += each.text
      lineStart = false
      return
    }
    const before = lastChar(out)
    const after = firstChar(runs[index + 1]?.text)
    let text = withHtml(each, lineStart, before, after)
    // A delimiter that starts right after the same character reads as one longer delimiter: the run stays plain.
    if (before !== undefined && MARKERS.includes(before) && text.startsWith(before)) text = escapeText(each.text, lineStart)
    if (each.text.endsWith("\n")) lineStart = true
    else if (each.text !== "") lineStart = false
    out += text
  })
  return out
}

// A run with underline or a font: its Markdown (rendered below) between the inline HTML tags that carry them. The tags
// go outside the emphasis markers, so the markers keep touching the text; the neighbours the markers see are the tags.
function withHtml(each: Run, lineStart: boolean, before: string | undefined, after: string | undefined): string {
  const { underline, font, ...plain } = each.marks
  const styled = font?.family !== undefined || font?.size !== undefined
  if (!underline && !styled) return rendered(each, lineStart, before, after)
  const inner: Run = { ...each, marks: plain }
  const body = rendered(inner, false, ">", "<")
  const u = underline ? `<u>${body}</u>` : body
  return styled ? `${spanOpen(font!)}${u}</span>` : u
}

// An editable image: `![alt](url "title")`, the url written like a link's. An address a document may not carry is not written.
function imageMarkdown(image: Image): string {
  if (!safeImageUrl(image.url)) return ""
  const alt = escapeText(image.alt.replace(/\s*\n\s*/g, " "), false)
  return `![${alt}](${linkDestination({ url: image.url, title: image.title })})`
}

// One run as Markdown. Emphasis the reader would not open or close is dropped (its text stays); code and links stay.
function rendered(each: Run, lineStart: boolean, before: string | undefined, after: string | undefined): string {
  if (isPlain(each.marks)) return escapeText(each.text, lineStart)
  const outer: Run = { ...each, marks: { ...each.marks, bold: false, italic: false, strike: false } }
  const body = isPlain(outer.marks) ? escapeText(outer.text, lineStart) : marked(outer)
  const emphasis = each.marks.bold || each.marks.italic || each.marks.strike
  return emphasis && flanks(body.replace(/^ +| +$/g, ""), before, after) ? marked(each) : body
}

// Whether emphasis around `body` reads back: a delimiter touching punctuation on one side and a letter or digit on the
// other is neither an opening nor a closing one in Markdown.
function flanks(body: string, before: string | undefined, after: string | undefined): boolean {
  const startsPunct = isPunct(firstChar(body) ?? "") && body !== ""
  const endsPunct = isPunct(lastChar(body) ?? "") && body !== ""
  return !((startsPunct && before !== undefined && isWord(before)) || (endsPunct && after !== undefined && isWord(after)))
}

// A run with marks: its text wrapped in the markers (code innermost, the link outermost). Whitespace at the edges moves
// outside the markers, since Markdown does not open or close emphasis next to a space.
function marked(each: Run): string {
  const { marks } = each
  let inner = marks.code ? codeSpan(each.text) : escapeText(each.text, false)
  if (marks.bold) inner = wrapEdges(inner, "**")
  if (marks.italic) inner = wrapEdges(inner, "*")
  if (marks.strike) inner = wrapEdges(inner, "~~")
  return marks.link ? `[${inner}](${linkDestination(marks.link)})` : inner
}

function wrapEdges(inner: string, marker: string): string {
  const lead = inner.slice(0, inner.length - inner.replace(/^ +/, "").length)
  const trimmed = inner.slice(lead.length)
  const body = trimmed.replace(/ +$/, "")
  if (body === "") return inner
  return `${lead}${marker}${body}${marker}${trimmed.slice(body.length)}`
}

// Inline code: the backtick fence is longer than any run inside. The text is padded with a space on each side when it
// starts or ends with a backtick or a space, since the reader strips one space from each side of such a span.
function codeSpan(text: string): string {
  const fence = "`".repeat(longestRun(text, "`") + 1)
  const allSpaces = /^ *$/.test(text)
  const pad = !allSpaces && /^[` ]|[` ]$/.test(text) ? " " : ""
  return `${fence}${pad}${text}${pad}${fence}`
}

function linkDestination(link: Link): string {
  const bare = !(/[\s()<>\\]/.test(link.url) || link.url === "")
  const url = bare ? link.url : `<${link.url.replace(/[<>\\]/g, "\\$&")}>`
  return link.title === "" ? url : `${url} "${link.title.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
}

const endsMarkerAt = (text: string, at: number) => at >= text.length || text[at] === " " || text[at] === "\t"

// Escapes text for a paragraph. `lineStart` is true where the text begins a line, which is where a block marker (`#`,
// `>`, `-`, `+`, `=`, `1.`) would change its meaning. A hard break starts a new line too.
function escapeText(text: string, lineStart: boolean): string {
  let out = ""
  let begins = lineStart // the next character starts a line
  let head = lineStart // only digits have come since the line started
  let digits = 0
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i)!)
    const at = i
    i += ch.length
    if (ch === "\n") {
      out += "  \n"
      begins = true
      head = true
      digits = 0
      continue
    }
    // A space the reader would drop (at a line's start or before its break) is written as a character reference.
    if (ch === " " && (begins || text[at + 1] === "\n")) {
      out += "&#32;"
      begins = false
      head = false
      continue
    }
    let escaped: boolean
    switch (ch) {
      case "\\":
      case "`":
      case "*":
      case "_":
      case "[":
      case "]":
      case "<":
      case "&":
      case "~":
        escaped = true
        break
      case ">":
        escaped = begins
        break
      case "#": {
        let hashes = 0
        while (text[at + hashes] === "#") hashes++
        escaped = begins && hashes >= 1 && hashes <= 6 && endsMarkerAt(text, at + hashes)
        break
      }
      case "-":
      case "+":
        escaped = begins && endsMarkerAt(text, at + 1)
        break
      case "=":
        escaped = begins && /^=*$/.test(text.slice(at).trimEnd())
        break
      case ".":
      case ")":
        escaped = head && digits > 0 && endsMarkerAt(text, at + 1)
        break
      default:
        escaped = false
    }
    if (escaped) out += "\\"
    out += ch
    if (head && ch >= "0" && ch <= "9") digits++
    else head = false
    begins = false
  }
  return out
}

// ---------- tables ----------

// One cell: inline Markdown on a single line (a break reads as a space), the pipe escaped so it stays in its cell.
const cellMarkdown = (cell: Run[]): string => {
  const flat = cell.map((each) => (each.text.includes("\n") ? { ...each, text: each.text.replace(/\n/g, " ") } : each))
  return closeLine(openLine(inlineMarkdown(flat, false))).replace(/\|/g, "\\|")
}

const DELIMITER: Record<NonNullable<Align> | "none", string> = { left: ":---", right: "---:", center: ":---:", none: "---" }

/** A GFM table: the header, a delimiter row with the alignments, then the rows; short rows are padded to the widest. */
export function tableMarkdown(header: Run[][], rows: Run[][][], align: Align[] = []): string {
  const width = Math.max(1, header.length, ...rows.map((row) => row.length))
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, at) => cells[at] ?? "").join(" | ")} |`
  return [
    line(header.map(cellMarkdown)),
    line(Array.from({ length: width }, (_, at) => DELIMITER[align[at] ?? "none"])),
    ...rows.map((row) => line(row.map(cellMarkdown)))
  ].join("\n")
}
