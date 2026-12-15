// What an agent reads of a document: a compact outline (headings with section ids) or one section as Markdown, capped.
// A section is a heading plus the blocks after it up to the next heading of the same or a higher level; its id is its
// position among the headings ("s1", "s2", ...), so ids are valid against the document that was read.
import { parse, write } from "./markdown"
import { pruneIds } from "./block-ids"
import { fromTree, type PMNode, toTree } from "./prose"

export interface Section {
  id: string
  /** Heading level; 0 for the preface (blocks before the first heading). */
  level: number
  title: string
  /** Index range of the section's blocks in the document's top-level content (end exclusive). */
  start: number
  end: number
}

export interface OutlineQuery {
  section?: string
  maxChars?: number
}

export const DEFAULT_MAX_CHARS = 4000
export const PREFACE = "s0"

export const blocksOf = (tree: PMNode): PMNode[] => tree.content ?? []

const plain = (node: PMNode): string => node.text ?? (node.content ?? []).map(plain).join("")

/** The sections of a document, preface first when it exists. */
export function sections(tree: PMNode): Section[] {
  const blocks = blocksOf(tree)
  const heads = blocks.flatMap((block, index) => (block.type === "heading" ? [index] : []))
  const out: Section[] = []
  if ((heads[0] ?? blocks.length) > 0) out.push({ id: PREFACE, level: 0, title: "", start: 0, end: heads[0] ?? blocks.length })
  heads.forEach((start, n) => {
    const level = Number(blocks[start]!.attrs?.level ?? 1)
    const next = heads.slice(n + 1).find((at) => Number(blocks[at]!.attrs?.level ?? 1) <= level)
    out.push({ id: `s${n + 1}`, level, title: plain(blocks[start]!), start, end: next ?? blocks.length })
  })
  return out
}

export const markdownOfBlocks = (blocks: PMNode[]): string => write(fromTree(pruneIds({ type: "doc", content: blocks }, new Set())))

/** Markdown (a fragment) as top-level blocks of an artifact document (rich: tables, images, underline and fonts). */
export const blocksFromMarkdown = (markdown: string): PMNode[] => {
  const content = toTree(parse(markdown, { rich: true }), true).content ?? []
  return content.length === 1 && content[0]!.type === "paragraph" && !content[0]!.content ? [] : content
}

const cap = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max)}\n... (cut at ${max} characters; ask for one section)`)

/** The outline, or one section's Markdown when `section` is given. Unknown section: the error lists the ones that exist. */
export function outline(tree: PMNode, query: OutlineQuery = {}): string {
  const max = query.maxChars ?? DEFAULT_MAX_CHARS
  const all = sections(tree)
  if (query.section) {
    const found = all.find((each) => each.id === query.section)
    if (!found) throw new Error(`No section "${query.section}". Sections: ${all.map((each) => each.id).join(", ") || "none"}`)
    return cap(markdownOfBlocks(blocksOf(tree).slice(found.start, found.end)), max)
  }
  const lines = all.map((each) => {
    const size = markdownOfBlocks(blocksOf(tree).slice(each.start, each.end)).length
    return `${each.id} ${each.level ? `${"#".repeat(each.level)} ${each.title}` : "(before the first heading)"} · ${size} chars`
  })
  return cap(lines.join("\n"), max)
}
