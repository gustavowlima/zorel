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

/** Replaces `find` in one text node of the scope; it must appear exactly once, so an edit never lands in the wrong place. */
function replaceText(blocks: PMNode[], find: string, replace: string): PMNode[] {
  let hits = 0
  const count = (node: PMNode) => {
    if (node.text !== undefined) hits += node.text.split(find).length - 1
    node.content?.forEach(count)
  }
  blocks.forEach(count)
  if (hits !== 1) throw new Error(hits === 0 ? `Text not found: "${find}". Read the document again.` : `Text appears ${hits} times; give more of the sentence or a section.`)
  const swap = (node: PMNode): PMNode => {
    if (node.text !== undefined) return node.text.includes(find) ? { ...node, text: node.text.replace(find, () => replace) } : node
    return node.content ? { ...node, content: node.content.map(swap) } : node
  }
  return blocks.map(swap)
}

type Of<N extends DocOp["op"]> = Extract<DocOp, { op: N }>
type Steps = { [N in DocOp["op"]]: (tree: PMNode, op: Of<N>) => PMNode }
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
  append: (tree, op) => {
    const blocks = blocksOf(tree)
    const last = blocks[blocks.length - 1]
    const base = blocks.length === 1 && last?.type === "paragraph" && !last.content ? [] : blocks
    return withBlocks(tree, [...base, ...blocksFromMarkdown(op.markdown)])
  }
}

const step = (tree: PMNode, op: DocOp): PMNode => (STEPS[op.op] as (tree: PMNode, op: DocOp) => PMNode)(tree, op)

export function applyOps(tree: PMNode, ops: ReadonlyArray<DocOp>): OpResult {
  try {
    const doc = ops.reduce(step, tree)
    return { ok: true, doc, summary: ops.map((op) => op.op).join(", ") }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
