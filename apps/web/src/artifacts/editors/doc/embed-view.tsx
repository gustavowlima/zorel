// How an embedded artifact draws in the document: the shared EmbedCard in a node view. The node holds only the reference;
// the card resolves it (a denied or missing source is a card of its own, never an error). Unlink removes the block.
import type { ArtifactRef } from "@zorel/client"
import { type NodeViewProps, NodeViewWrapper } from "@tiptap/react"
import { EmbedCard } from "../../shared/embed"

/** The reference a node carries, or null when it is not a usable one (a damaged node draws nothing and never throws). */
export const refOfNode = (value: unknown): ArtifactRef | null =>
  value && typeof value === "object" && typeof (value as { artifact?: unknown }).artifact === "string" && (value as { artifact: string }).artifact ? (value as ArtifactRef) : null

export function EmbedNodeView({ node, editor, deleteNode }: NodeViewProps) {
  const reference = refOfNode(node.attrs.ref)
  return (
    <NodeViewWrapper className="zr-embed my-3 [&.ProseMirror-selectednode]:outline-2 [&.ProseMirror-selectednode]:outline-offset-2 [&.ProseMirror-selectednode]:outline-accent" data-embed="" contentEditable={false}>
      {reference && <EmbedCard reference={reference} size="md" editable={editor.isEditable} onUnlink={deleteNode} />}
    </NodeViewWrapper>
  )
}
