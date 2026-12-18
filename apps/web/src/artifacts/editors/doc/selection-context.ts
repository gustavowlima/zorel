// What "Pedir ao agente" sends for a piece of the document: the section it sits in (an id from doc-core's outline, valid
// for the version the person is looking at), a label and the selected text. Pure.
import type { ArtifactMeta, SelectionContext } from "@zorel/client"
import { type PMNode, sections } from "@zorel/doc-core"

const MAX_EXCERPT = 4000
const MAX_LABEL = 200

const plain = (node: PMNode): string => node.text ?? (node.content ?? []).map(plain).join("")

/** The most specific section (the last one that starts at or before the block) holding top-level block `index`. */
export function sectionAt(tree: PMNode, index: number) {
  return sections(tree).filter((each) => each.start <= index && index < each.end).at(-1)
}

export function selectionContext(input: { artifact: ArtifactMeta; tree: PMNode; blockIndex: number; excerpt: string; fallbackLabel: string }): SelectionContext {
  const at = sectionAt(input.tree, input.blockIndex)
  const label = (at?.title || input.fallbackLabel).slice(0, MAX_LABEL)
  return {
    artifactId: input.artifact.id,
    kind: "document",
    version: input.artifact.currentVersion,
    label,
    ...(at ? { target: at.id } : {}),
    ...(input.excerpt ? { excerpt: input.excerpt.slice(0, MAX_EXCERPT) } : {})
  }
}

export const blockText = (tree: PMNode, index: number): string => plain(tree.content?.[index] ?? { type: "paragraph" })
