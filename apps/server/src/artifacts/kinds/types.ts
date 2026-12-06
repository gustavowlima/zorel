// The shapes every kind adapter shares. Apart from index.ts so an adapter file can import them without a cycle.
import type { EditableKind, KindOp } from "@zorel/contracts/artifacts"
import type { Effect } from "effect"
import type * as Y from "yjs"

export interface Author { readonly type: "person" | "agent"; readonly id: string; readonly runId?: string }
export interface OutlineQuery { readonly section?: string; readonly range?: string; readonly maxChars?: number }
export interface Snapshot { readonly bytes: Uint8Array; readonly contentType: string }
export interface Applied { readonly version: number; readonly summary: string }
export class OpError { readonly _tag = "OpError"; constructor(readonly message: string, readonly outline?: string) {} }

export interface KindAdapter<K extends EditableKind> {
  readonly kind: K
  empty(): Uint8Array // a Yjs update for a new artifact
  toSnapshot(doc: Y.Doc): Snapshot // a saved version
  outline(doc: Y.Doc, query: OutlineQuery): string // what agents read: compact, capped
  /** Replaces the live content with a saved version's bytes (a restore, an import) as one transaction under `who`; the diff keeps what is equal. */
  fromSnapshot(doc: Y.Doc, bytes: Uint8Array, who: Author): Effect.Effect<void, OpError>
  apply(doc: Y.Doc, ops: ReadonlyArray<KindOp<K>>, who: Author): Effect.Effect<Applied, OpError>
  preview?(doc: Y.Doc): Effect.Effect<{ readonly svg: string }, OpError> // only the board; docs and sheets use the excerpt
}

