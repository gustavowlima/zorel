// Backlinks (spec 044 embedded references): which references a saved board or document holds, kept in `artifact_refs` for the
// embedder whenever it is saved. A dictionary by kind; each extractor is tiny and isolated so the exact shape of an embed in a
// board's JSON or a document's tree can change in one place. A kind or shape without embeds gives [].
import { ArtifactRef } from "@zorel/contracts/refs"
import { decodeDoc, type PMNode } from "@zorel/doc-core"
import { Effect, Option, Schema } from "effect"
import type { Repository } from "../../db.ts"

const decodeRef = Schema.decodeUnknownOption(ArtifactRef)
// A reference without a mode follows its source (an inline data table stores only `{ artifact }`).
const refOf = (raw: unknown): ArtifactRef[] => Option.match(decodeRef(raw && typeof raw === "object" ? { mode: "live", ...raw } : raw), { onNone: () => [], onSome: (ref) => [ref] })
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** A board: `{ type: "embed", ref }` among the elements of the `zorel-board` JSON. */
const boardRefs = (bytes: Uint8Array): ArtifactRef[] => {
  const raw = JSON.parse(text(bytes)) as { elements?: unknown }
  const elements = Array.isArray(raw.elements) ? (raw.elements as Array<{ type?: unknown; ref?: unknown }>) : []
  return elements.flatMap((e) => (e?.type === "embed" ? refOf(e.ref) : []))
}

/** A document: a node `{ type: "embed" | "dataTable", attrs: { ref } }` anywhere in any page's tree (an inline table is a use of the table like a card is). */
const REF_NODES: ReadonlySet<string> = new Set(["embed", "dataTable"])
export const treeRefs = (node: PMNode, types: ReadonlySet<string> = REF_NODES): ArtifactRef[] => [...(types.has(node.type) ? refOf(node.attrs?.ref) : []), ...(node.content ?? []).flatMap((child) => treeRefs(child, types))]
const docRefs = (bytes: Uint8Array): ArtifactRef[] => decodeDoc(text(bytes)).pages.flatMap((page) => treeRefs(page.tree))

const EXTRACTORS: Readonly<Record<string, (bytes: Uint8Array) => ArtifactRef[]>> = { board: boardRefs, document: docRefs }

export const holdsRefs = (kind: string): boolean => kind in EXTRACTORS
/** The references of a saved version; unreadable bytes hold none. */
export const refsOf = (kind: string, bytes: Uint8Array): ArtifactRef[] => {
  try {
    return EXTRACTORS[kind]?.(bytes) ?? []
  } catch {
    return []
  }
}

/** One row per distinct local target (other servers are not indexed here); a whole-artifact reference has no target. */
export const refRows = (refs: ReadonlyArray<ArtifactRef>, createdAt: number) => {
  const rows = new Map<string, { toArtifact: string; targetKind: string | null; targetId: string | null; createdAt: number }>()
  for (const r of refs) {
    if (r.origin !== undefined) continue
    const row = { toArtifact: r.artifact, targetKind: r.target?.kind ?? null, targetId: r.target?.id ?? null, createdAt }
    rows.set(`${row.toArtifact}|${row.targetKind}|${row.targetId}`, row)
  }
  return [...rows.values()]
}

/** Rebuilds the index of one embedder from its saved bytes. A failure is logged: it never fails the save. */
export const indexRefs = (store: Pick<Repository, "replaceArtifactRefs">, id: string, kind: string, bytes: Uint8Array) =>
  holdsRefs(kind)
    ? store.replaceArtifactRefs(id, refRows(refsOf(kind, bytes), Date.now())).pipe(Effect.catchCause((c) => Effect.logWarning(`refs index of ${id} failed: ${String(c)}`)))
    : Effect.void
