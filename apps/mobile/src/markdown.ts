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
// isn't an address with a host. The authority ends at / ? # and at \ (which browsers read as /); the user info before
// the last @ goes (S6: google.com@evil.com is evil.com); a label in another script shows as punycode (xn--…), so a
// look-alike of a known name can't pass for it (QA revision 4).
export function hostOf(href: string): string {
  const clean = href.replace(/\p{Cf}/gu, "").trim()
  const authority = /^[a-z][a-z\d+.-]*:\/\/([^/?#\\]*)/i.exec(clean)?.[1]
  if (authority === undefined) return clean
  const at = authority.slice(authority.lastIndexOf("@") + 1)
  if (at.startsWith("[")) return at.toLowerCase() // an IPv6 address
  const colon = at.lastIndexOf(":")
  const [host, port] = colon >= 0 && /^\d*$/.test(at.slice(colon + 1)) ? [at.slice(0, colon), at.slice(colon)] : [at, ""]
  return `${host
    .toLowerCase()
    .split(".")
    .map((label) => (/[^\p{ASCII}]/u.test(label) ? punycode(label) : label))
    .join(".")}${port}`
}

// Only web links open from a reply (QA MD1): http and https. Another scheme (zorel://, tel:, sms:, another app's) is
// only copied, so an agent's reply can't start a pairing, a call or another app.
export const isWebLink = (href: string) => /^https?:\/\//i.test(href.replace(/\p{Cf}/gu, "").trim())

// RFC 3492 (Punycode) for one label, with the IDNA prefix: "münchen" → "xn--mnchen-3ya".
export function punycode(label: string): string {
  const BASE = 36
  const TMIN = 1
  const TMAX = 26
  const adapt = (delta: number, points: number, first: boolean) => {
    let d = first ? Math.floor(delta / 700) : delta >> 1
    d += Math.floor(d / points)
    let k = 0
    while (d > ((BASE - TMIN) * TMAX) >> 1) {
      d = Math.floor(d / (BASE - TMIN))
      k += BASE
    }
    return k + Math.floor(((BASE - TMIN + 1) * d) / (d + 38))
  }
  const digit = (d: number) => String.fromCharCode(d < 26 ? 97 + d : 22 + d)
  const points = [...label].map((c) => c.codePointAt(0) ?? 0)
  let out = points
    .filter((c) => c < 128)
    .map((c) => String.fromCharCode(c))
    .join("")
  const basic = out.length
  let handled = basic
  if (basic > 0) out += "-"
  let n = 128
  let delta = 0
  let bias = 72
  while (handled < points.length) {
    const m = Math.min(...points.filter((c) => c >= n))
    delta += (m - n) * (handled + 1)
    n = m
    for (const c of points) {
      if (c < n) delta++
      if (c !== n) continue
      let q = delta
      for (let k = BASE; ; k += BASE) {
        const t = k <= bias ? TMIN : k >= bias + TMAX ? TMAX : k - bias
        if (q < t) break
        out += digit(t + ((q - t) % (BASE - t)))
        q = Math.floor((q - t) / (BASE - t))
      }
      out += digit(q)
      bias = adapt(delta, handled + 1, handled === basic)
      delta = 0
      handled++
    }
    delta++
    n++
  }
  return `xn--${out}`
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
