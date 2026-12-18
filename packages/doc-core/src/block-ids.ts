// Stable block ids (spec 044, links). A heading and a collapsible section carry an `id` attribute in the live document, so
// a link to one survives edits and reordering. The saved Markdown writes an id only for a heading that a link points at
// (`pruneIds`); any other heading gets its id again, deterministically, when a version is read (`ensureIds`).
import { isBlockId } from "./rich"
import { parseRef } from "./links"
import type { PMNode } from "./prose"

/** The node types that hold an id. */
export const ID_TYPES = ["heading", "details"] as const
const holdsId = (node: PMNode) => (ID_TYPES as readonly string[]).includes(node.type)

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"

/** A new random id (8 characters); `rand` is injectable for tests. */
export function newBlockId(rand: () => number = Math.random): string {
  return Array.from({ length: 8 }, () => ALPHABET[Math.floor(rand() * ALPHABET.length)]).join("")
}

/** A deterministic id from a seed (FNV-1a, two rounds), always valid for `isBlockId`. */
export function hashId(seed: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (const char of seed) {
    a = Math.imul(a ^ char.charCodeAt(0), 0x01000193) >>> 0
    b = Math.imul(b + a, 0x85ebca6b) >>> 0
  }
  return (a.toString(36) + b.toString(36)).padStart(8, "0").slice(0, 8)
}

const plain = (node: PMNode): string => node.text ?? (node.content ?? []).map(plain).join("")

const map = (node: PMNode, fn: (node: PMNode) => PMNode): PMNode => {
  const next = fn(node)
  return next.content ? { ...next, content: next.content.map((child) => map(child, fn)) } : next
}

const withId = (node: PMNode, id: string | null): PMNode => {
  const { id: _drop, ...rest } = node.attrs ?? {}
  return { ...node, attrs: id ? { ...rest, id } : rest }
}

/** The tree with an id on every heading and section that has none or repeats one; the ids are derived from `seed`, the kind, the position and the text. */
export function ensureIds(tree: PMNode, seed: string): PMNode {
  const seen = new Set<string>()
  const count: Record<string, number> = {}
  return map(tree, (node) => {
    if (!holdsId(node)) return node
    const current = typeof node.attrs?.id === "string" && isBlockId(node.attrs.id) ? node.attrs.id : null
    if (current && !seen.has(current)) return (seen.add(current), node)
    const n = (count[node.type] ?? 0) + 1
    count[node.type] = n
    let id = hashId(`${seed}:${node.type}:${n}:${node.type === "heading" ? plain(node) : ""}`)
    for (let salt = 1; seen.has(id); salt++) id = hashId(`${id}:${salt}`)
    seen.add(id)
    return withId(node, id)
  })
}

/** The tree keeping only the heading ids in `keep` (sections never keep one: they are not link targets). */
export const pruneIds = (tree: PMNode, keep: ReadonlySet<string>): PMNode =>
  map(tree, (node) => (holdsId(node) && node.attrs?.id && !(node.type === "heading" && keep.has(String(node.attrs.id))) ? withId(node, null) : node))

/** The block ids that links in the tree point at (any page of this artifact: `zorel://artifact/<id>#block=…`). */
export function linkedBlocks(tree: PMNode): Set<string> {
  const out = new Set<string>()
  const visit = (node: PMNode) => {
    for (const mark of node.marks ?? []) {
      const ref = mark.type === "link" ? parseRef(String(mark.attrs?.href ?? "")) : null
      if (ref?.block) out.add(ref.block)
    }
    node.content?.forEach(visit)
  }
  visit(tree)
  return out
}

export interface Heading {
  id: string
  level: number
  text: string
}

/** The headings of a tree in order (those with an id), for the outline and the link picker. */
export function headingsOf(tree: PMNode): Heading[] {
  const out: Heading[] = []
  const visit = (node: PMNode) => {
    if (node.type === "heading" && typeof node.attrs?.id === "string") out.push({ id: node.attrs.id, level: Number(node.attrs.level ?? 1), text: plain(node) })
    node.content?.forEach(visit)
  }
  visit(tree)
  return out
}
