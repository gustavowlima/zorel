// A plain SVG snapshot of part of a document (spec 044 embedded references): the text of a page, a section or a block laid out
// as <text> lines, in the document's own heading / paragraph / list styling kept simple. No editor, no images, no embeds inside
// it (depth 1). Transparent with light ink: it sits on the app's dark cards, which is how a document looks there. Pure and deterministic: equal input gives equal bytes, so the server can cache and ETag it.
import { sections } from "./outline"
import type { DocModel } from "./doc-model"
import type { PMNode } from "./prose"

export interface DocTarget { readonly kind: string; readonly id: string }
export interface DocSvg { readonly svg: string; readonly w: number; readonly h: number }

const PAD = 16
const MAX_HEIGHT = 640
const MIN_HEIGHT = 48
const HEADING_SIZE: Readonly<Record<number, number>> = { 1: 28, 2: 22, 3: 18 }
const BODY = 15

const plain = (node: PMNode): string => node.text ?? (node.content ?? []).map(plain).join("")
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const findById = (node: PMNode, id: string): PMNode | undefined => {
  if (node.attrs?.id === id) return node
  for (const child of node.content ?? []) {
    const found = findById(child, id)
    if (found) return found
  }
  return undefined
}

/**
 * The top-level blocks a target names, or undefined when it is not in this document. No target: the first page.
 * A section id is its position among the headings of one page, so it repeats across pages: the target id is `<pageId>/<sectionId>`.
 * A bare `<sectionId>` is looked up page by page, first match wins.
 */
export const docTargetBlocks = (model: DocModel, target?: DocTarget): PMNode[] | undefined => {
  if (!target) return model.pages[0]?.tree.content ?? []
  if (target.kind === "page") return model.pages.find((p) => p.id === target.id)?.tree.content ?? undefined
  if (target.kind === "section") {
    const slash = target.id.indexOf("/")
    const pageId = slash < 0 ? undefined : target.id.slice(0, slash)
    const sectionId = slash < 0 ? target.id : target.id.slice(slash + 1)
    for (const page of model.pages) {
      if (pageId !== undefined && page.id !== pageId) continue
      const found = sections(page.tree).find((s) => s.id === sectionId)
      if (found) return (page.tree.content ?? []).slice(found.start, found.end)
    }
    return undefined
  }
  if (target.kind === "block") {
    for (const page of model.pages) {
      const found = findById(page.tree, target.id)
      if (found) return [found]
    }
  }
  return undefined
}

interface Line { readonly text: string; readonly size: number; readonly bold: boolean; readonly mono: boolean; readonly x: number; readonly gap: number }

/** Greedy wrap by an average glyph width; the preview does not measure text. */
const wrap = (text: string, chars: number): string[] => {
  const out: string[] = []
  for (const para of text.split("\n")) {
    let cur = ""
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (cur && cur.length + 1 + word.length > chars) {
        out.push(cur)
        cur = word
      }
      else cur = cur ? `${cur} ${word}` : word
    }
    out.push(cur)
  }
  return out
}

type Flow = (node: PMNode, x: number, prefix: string, gap: number) => Line[]

const LEAVES: Readonly<Record<string, string>> = { image: "[image]", horizontalRule: "" }

/** The lines of one node: a dictionary by node type, anything unknown falls back to its text. */
const flowOf = (width: number): Flow => {
  const chars = (size: number, x: number) => Math.max(6, Math.floor((width - 2 * PAD - x) / (size * 0.55)))
  const text = (t: string, size: number, x: number, gap: number, bold = false, mono = false): Line[] =>
    wrap(t, chars(size, x)).map((l, i) => ({ text: l, size, bold, mono, x, gap: i === 0 ? gap : 0 }))
  const flow: Flow = (node, x, prefix, gap) => {
    const kids = node.content ?? []
    switch (node.type) {
      case "heading": return text(plain(node), HEADING_SIZE[Number(node.attrs?.level ?? 1)] ?? BODY, x, gap + 4, true)
      case "paragraph": return text(prefix + plain(node), BODY, x, gap)
      case "codeBlock": return text(plain(node), 12, x, gap, false, true)
      case "bulletList": return kids.flatMap((item, i) => flow(item, x + 14, "• ", i === 0 ? gap : 2))
      case "orderedList": return kids.flatMap((item, i) => flow(item, x + 14, `${i + 1}. `, i === 0 ? gap : 2))
      case "listItem": return kids.flatMap((k, i) => flow(k, x, i === 0 ? prefix : "", i === 0 ? gap : 0))
      case "blockquote": return kids.flatMap((k, i) => flow(k, x + 12, "", i === 0 ? gap : 2))
      case "dataTable": return text("[data table]", BODY, x, gap, true)
      // A plain titled card: what it points at is named, never drawn (depth 1).
      case "embed": return text(`[embed: ${String((node.attrs?.ref as { target?: { kind?: string } } | null)?.target?.kind ?? "artifact")}]`, BODY, x, gap, true)
      case "table": return kids.flatMap((row, i) => text((row.content ?? []).map(plain).join(" | "), BODY, x, i === 0 ? gap : 2))
      default: {
        if (node.type in LEAVES) return LEAVES[node.type] ? text(LEAVES[node.type]!, BODY, x, gap) : []
        if (kids.length) return kids.flatMap((k, i) => flow(k, x, "", i === 0 ? gap : 2))
        return node.text ? text(node.text, BODY, x, gap) : []
      }
    }
  }
  return flow
}

/** The blocks as an SVG `width` wide; as tall as the text needs, cut at a sane maximum with an ellipsis. */
export const docToSvg = (blocks: readonly PMNode[], width: number): DocSvg => {
  const flow = flowOf(width)
  const lines = blocks.flatMap((b) => flow(b, 0, "", 8))
  const out: string[] = []
  let y = PAD
  let cut = false
  for (const l of lines) {
    const top = y + l.gap
    if (top + l.size * 1.45 > MAX_HEIGHT - PAD) { cut = true; break }
    y = top + l.size * 1.45
    out.push(`<text x="${PAD + l.x}" y="${Math.round(y - l.size * 0.3)}" font-size="${l.size}" font-family="${l.mono ? "ui-monospace,monospace" : "system-ui,sans-serif"}"${l.bold ? ' font-weight="700"' : ""} fill="#E5E7EB" xml:space="preserve">${esc(l.text)}</text>`)
  }
  if (cut) out.push(`<text x="${PAD}" y="${Math.round(y + BODY)}" font-size="${BODY}" font-family="system-ui,sans-serif" fill="#9CA3AF">…</text>`)
  const h = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.round(y + (cut ? BODY + PAD : PAD))))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${h}" width="${width}" height="${h}">${out.join("")}</svg>`
  return { svg, w: width, h }
}
