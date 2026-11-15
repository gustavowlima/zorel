// A reply's Markdown as the phone draws it (design spec §11.2), parsed by the web's analyser (mdast with GFM:
// mdast-util-from-markdown + micromark-extension-gfm + mdast-util-gfm, pure JS) and folded into a small model the
// screen renders without deciding anything: every heading is one step (an agent's "#" never outgrows the chat's
// title), lists go two levels deep at most, an image is never loaded (a chip that opens the link sheet), raw HTML,
// footnotes and formulas stay text. Pure, so each node kind is tested (markdown.test.ts).
import type { Nodes, PhrasingContent, RootContent } from "mdast"
import { fromMarkdown } from "mdast-util-from-markdown"
import { gfmFromMarkdown } from "mdast-util-gfm"
import { gfm } from "micromark-extension-gfm"

export type Inline =
  | { readonly t: "text"; readonly text: string; readonly strong: boolean; readonly em: boolean; readonly del: boolean }
  | { readonly t: "code"; readonly text: string }
  | { readonly t: "link"; readonly href: string; readonly children: ReadonlyArray<Inline> }
  | { readonly t: "image"; readonly alt: string; readonly href: string }
  | { readonly t: "break" }

export type Item = { readonly check: boolean | null; readonly blocks: ReadonlyArray<Block> }
export type Block =
  | { readonly t: "p"; readonly inlines: ReadonlyArray<Inline> }
  | { readonly t: "heading"; readonly inlines: ReadonlyArray<Inline> }
  | { readonly t: "list"; readonly ordered: boolean; readonly start: number; readonly level: 1 | 2; readonly items: ReadonlyArray<Item> }
  | { readonly t: "code"; readonly lang: string; readonly text: string }
  | { readonly t: "quote"; readonly blocks: ReadonlyArray<Block> }
  | { readonly t: "table"; readonly head: ReadonlyArray<ReadonlyArray<Inline>>; readonly rows: ReadonlyArray<ReadonlyArray<ReadonlyArray<Inline>>> }
  | { readonly t: "rule" }

type Style = { strong: boolean; em: boolean; del: boolean }
const PLAIN: Style = { strong: false, em: false, del: false }

// The text a node holds, for what's shown as plain text (HTML, references, footnotes).
function textOf(node: Nodes): string {
  if ("value" in node && typeof node.value === "string") return node.value
  if ("children" in node) return (node.children as Nodes[]).map(textOf).join("")
  return ""
}

function inlines(nodes: ReadonlyArray<PhrasingContent>, style: Style = PLAIN): Inline[] {
  return nodes.flatMap((n): Inline[] => {
    switch (n.type) {
      case "text":
        return [{ t: "text", text: n.value, ...style }]
      case "strong":
        return inlines(n.children, { ...style, strong: true })
      case "emphasis":
        return inlines(n.children, { ...style, em: true })
      case "delete":
        return inlines(n.children, { ...style, del: true })
      case "inlineCode":
        return [{ t: "code", text: n.value }]
      case "break":
        return [{ t: "break" }]
      case "link":
        return [{ t: "link", href: n.url, children: inlines(n.children, style) }]
      case "image":
        return [{ t: "image", alt: n.alt ?? "", href: n.url }]
      // Raw HTML, references without their definition, footnotes: text, never interpreted.
      default:
        return [{ t: "text", text: n.type === "html" ? n.value : textOf(n), ...style }]
    }
  })
}

function blocks(nodes: ReadonlyArray<RootContent>, level: number): Block[] {
  return nodes.flatMap((n): Block[] => {
    switch (n.type) {
      case "paragraph":
        return [{ t: "p", inlines: inlines(n.children) }]
      case "heading":
        return [{ t: "heading", inlines: inlines(n.children) }]
      case "list": {
        const here = (Math.min(level + 1, 2) as 1 | 2)
        return [
          {
            t: "list",
            ordered: !!n.ordered,
            start: n.start ?? 1,
            level: here,
            items: n.children.map((item) => ({ check: item.checked ?? null, blocks: blocks(item.children, here) }))
          }
        ]
      }
      case "code":
        return [{ t: "code", lang: n.lang ?? "", text: n.value }]
      case "blockquote":
        return [{ t: "quote", blocks: blocks(n.children, level) }]
      case "table": {
        const [head, ...rows] = n.children
        const cells = (row: (typeof n.children)[number]) => row.children.map((c) => inlines(c.children))
        return [{ t: "table", head: head ? cells(head) : [], rows: rows.map(cells) }]
      }
      case "thematicBreak":
        return [{ t: "rule" }]
      case "html":
        return [{ t: "p", inlines: [{ t: "text", text: n.value, ...PLAIN }] }]
      case "definition":
        return []
      default:
        // Footnote definitions and anything else: their text, as a paragraph.
        return [{ t: "p", inlines: [{ t: "text", text: textOf(n), ...PLAIN }] }]
    }
  })
}

export function parse(markdown: string): Block[] {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] })
  return blocks(tree.children, 0)
}

// A link's host, whole and without invisible format characters (S7), for "Open {host}?"; the text itself when it
// isn't a web address.
export function hostOf(href: string): string {
  const clean = href.replace(/\p{Cf}/gu, "").trim()
  const m = /^[a-z][a-z\d+.-]*:\/\/([^/?#]+)/i.exec(clean)
  return m?.[1] ? m[1].replace(/^[^@]*@/, "") : clean
}

// A long code block shows its first lines and "Show all · {n} lines".
export const CODE_LINES = 14
export function codePreview(text: string, open: boolean): { readonly shown: string; readonly total: number; readonly cut: boolean } {
  const lines = text.split("\n")
  const cut = !open && lines.length > CODE_LINES
  return { shown: cut ? lines.slice(0, CODE_LINES).join("\n") : text, total: lines.length, cut }
}

// The words of some inlines, for a screen reader's name (a link, a table cell).
export const inlineText = (items: ReadonlyArray<Inline>): string =>
  items.map((i) => (i.t === "text" || i.t === "code" ? i.text : i.t === "link" ? inlineText(i.children) : i.t === "image" ? i.alt : "\n")).join("")
