// The writes an agent may make on a document (the `DocOp` contract), applied to a ProseMirror document as JSON. Pure:
// the input is not changed; a failing op fails the whole batch with a message naming what to read again.
import type { DocOp } from "@zorel/contracts/doc"
import { blocksFromMarkdown, blocksOf, sections } from "./outline"
import type { PMNode } from "./prose"

export type OpResult = { ok: true; doc: PMNode; summary: string } | { ok: false; error: string }

const sectionOf = (tree: PMNode, id: string) => {
  const all = sections(tree)
  const found = all.find((each) => each.id === id)
  if (!found) throw new Error(`No section "${id}". Sections: ${all.map((each) => each.id).join(", ") || "none"}`)
  return found
}

const withBlocks = (tree: PMNode, blocks: PMNode[]): PMNode => ({ ...tree, content: blocks.length ? blocks : [{ type: "paragraph" }] })

type Mark = NonNullable<PMNode["marks"]>[number]
/** The inserted nodes keep the look of the text they replace (a word changed inside a bold line stays bold). */
const wearing = (nodes: PMNode[], marks: readonly Mark[] = []): PMNode[] =>
  nodes.map((node) => ({ ...node, marks: [...marks.filter((mark) => !node.marks?.some((own) => own.type === mark.type)), ...(node.marks ?? [])] })).map(({ marks: all, ...node }) => (all.length ? { ...node, marks: all } : node))

/**
 * One line of Markdown as inline nodes. Wrapped in two marks that the parser leaves alone, so spaces at the ends stay and
 * "1. a" or "# a" is text, not a list or a heading.
 */
function inlineOf(line: string): PMNode[] {
  const nodes = (blocksFromMarkdown(`.${line}.`)[0]?.content ?? []).map((node) => ({ ...node }))
  const first = nodes[0]
  const last = nodes[nodes.length - 1]
  if (!first?.text?.startsWith(".") || !last?.text?.endsWith(".")) return [{ type: "text", text: line }]
  first.text = first.text.slice(1)
  last.text = last.text!.slice(0, -1)
  return nodes.filter((node) => node.text !== "")
}

const isCode = (block: PMNode, node: PMNode) => block.type === "codeBlock" || !!node.marks?.some((mark) => mark.type === "code")

/**
 * `block` with the `find` inside its child `index` replaced by Markdown: one line goes in the line; several become the
 * rest of this block and new blocks after it. Code keeps the text as it was given.
 */
function replaceIn(block: PMNode, index: number, find: string, replace: string): PMNode[] {
  const content = block.content!
  const node = content[index]!
  if (isCode(block, node)) return [{ ...block, content: content.map((each) => (each === node ? { ...node, text: node.text!.replace(find, () => replace) } : each)).filter((each) => each.text !== "") }]
  const at = node.text!.indexOf(find)
  const piece = (text: string): PMNode[] => (text ? [{ ...node, text }] : [])
  const before = [...content.slice(0, index), ...piece(node.text!.slice(0, at))]
  const after = [...piece(node.text!.slice(at + find.length)), ...content.slice(index + 1)]
  const host = (inline: PMNode[]): PMNode => ({ ...block, content: inline })
  if (!replace.includes("\n")) return [host([...before, ...wearing(inlineOf(replace), node.marks), ...after])]
  const blocks = blocksFromMarkdown(replace)
  const head = blocks[0]?.type === "paragraph" ? wearing(blocks.shift()!.content ?? [], node.marks) : []
  const tail = blocks[blocks.length - 1]
  if (!tail) return [host([...before, ...head, ...after])]
  if (after.length) {
    if (tail.type === "paragraph") blocks[blocks.length - 1] = { ...tail, content: [...(tail.content ?? []), ...after] }
    else blocks.push({ type: "paragraph", content: after.map((each, n) => (n === 0 && each.text ? { ...each, text: each.text.trimStart() } : each)).filter((each) => each.text !== "") })
  }
  const start = [...before, ...head]
  return start.length ? [host(start), ...blocks] : blocks
}

/** Replaces `find` in one text node of the scope; it must appear exactly once, so an edit never lands in the wrong place. */
function replaceText(blocks: PMNode[], find: string, replace: string): PMNode[] {
  let hits = 0
  const count = (node: PMNode) => {
    if (node.text !== undefined) hits += node.text.split(find).length - 1
    node.content?.forEach(count)
  }
  blocks.forEach(count)
  if (hits !== 1) throw new Error(hits === 0 ? `Text not found: "${find}". Read the document again.` : `Text appears ${hits} times; give more of the sentence or a section.`)
  const swap = (node: PMNode): PMNode[] => {
    const index = node.content?.findIndex((child) => child.text?.includes(find)) ?? -1
    if (index >= 0) return replaceIn(node, index, find, replace)
    return [node.content ? { ...node, content: node.content.flatMap(swap) } : node]
  }
  return blocks.flatMap(swap)
}

/** A block after the section `after` (default: the end of the page, replacing a lone empty paragraph). */
const placed = (tree: PMNode, block: PMNode, after: string | undefined): PMNode => {
  const blocks = blocksOf(tree)
  if (!after) return withBlocks(tree, [...(blocks.length === 1 && blocks[0]!.type === "paragraph" && !blocks[0]!.content ? [] : blocks), block])
  const at = sectionOf(tree, after)
  return withBlocks(tree, [...blocks.slice(0, at.end), block, ...blocks.slice(at.end)])
}

// The ops on the text of one page; the page ops (add, rename, delete, reorder) belong to the document (doc-model.ts).
type TreeOp = Exclude<DocOp, { op: "add_page" | "rename_page" | "delete_page" | "reorder_pages" }>
type Of<N extends TreeOp["op"]> = Extract<DocOp, { op: N }>
type Steps = { [N in TreeOp["op"]]: (tree: PMNode, op: Of<N>) => PMNode }
// One entry per op: a new op is a new row, no chain of conditions.
const STEPS: Steps = {
  replace_section: (tree, op) => {
    const at = sectionOf(tree, op.section)
    const blocks = blocksOf(tree)
    return withBlocks(tree, [...blocks.slice(0, at.start), ...blocksFromMarkdown(op.markdown), ...blocks.slice(at.end)])
  },
  insert_after: (tree, op) => {
    const at = sectionOf(tree, op.section)
    const blocks = blocksOf(tree)
    return withBlocks(tree, [...blocks.slice(0, at.end), ...blocksFromMarkdown(op.markdown), ...blocks.slice(at.end)])
  },
  replace_text: (tree, op) => {
    const blocks = blocksOf(tree)
    const at = op.section ? sectionOf(tree, op.section) : { start: 0, end: blocks.length }
    const scoped = replaceText(blocks.slice(at.start, at.end), op.find, op.replace)
    return withBlocks(tree, [...blocks.slice(0, at.start), ...scoped, ...blocks.slice(at.end)])
  },
  embed: (tree, op) => placed(tree, { type: "embed", attrs: { ref: op.ref } }, op.after),
  data_table: (tree, op) => placed(tree, { type: "dataTable", attrs: { ref: { artifact: op.table } } }, op.after),
  remove_data_table: (tree, op) => {
    const blocks = blocksOf(tree)
    const kept = blocks.filter((b) => !(b.type === "dataTable" && (b.attrs?.ref as { artifact?: string } | undefined)?.artifact === op.table))
    if (kept.length === blocks.length) throw new Error(`No data table "${op.table}" on this page. Read the document again.`)
    return withBlocks(tree, kept)
  },
  append: (tree, op) => {
    const blocks = blocksOf(tree)
    const last = blocks[blocks.length - 1]
    const base = blocks.length === 1 && last?.type === "paragraph" && !last.content ? [] : blocks
    return withBlocks(tree, [...base, ...blocksFromMarkdown(op.markdown)])
  }
}

const step = (tree: PMNode, op: DocOp): PMNode => {
  const run = (STEPS as Record<string, ((tree: PMNode, op: DocOp) => PMNode) | undefined>)[op.op]
  if (!run) throw new Error(`"${op.op}" changes the pages, not one page's text.`)
  return run(tree, op)
}

export function applyOps(tree: PMNode, ops: ReadonlyArray<DocOp>): OpResult {
  try {
    const doc = ops.reduce(step, tree)
    return { ok: true, doc, summary: ops.map((op) => op.op).join(", ") }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

/** One content op on one page's tree (the page and page ops are `applyDocOps`'s). */
export const treeStep = step
