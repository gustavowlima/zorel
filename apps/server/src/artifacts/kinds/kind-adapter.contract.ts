// The suite every kind adapter passes before it is registered in KIND_ADAPTERS (plan 2b, Liskov). A kind file calls
// `kindAdapterContract` with its adapter and a few ops of its own; nothing here knows what a kind is made of.
import { describe, expect, test } from "bun:test"
import type { EditableKind, KindOp } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import * as Y from "yjs"
import { type KindAdapter, OpError } from "./types.ts"

export interface ContractFixtures<K extends EditableKind> {
  /** Ops that change the artifact and succeed on a new one. */
  readonly valid: ReadonlyArray<KindOp<K>>
  /** One batch that must fail as a whole (names something that does not exist). */
  readonly invalid: ReadonlyArray<KindOp<K>>
}

const fresh = (adapter: KindAdapter<EditableKind>) => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, adapter.empty())
  return doc
}
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

export function kindAdapterContract<K extends EditableKind>(adapter: KindAdapter<K>, fixtures: ContractFixtures<K>): void {
  const who = { type: "agent", id: "a1" } as const
  describe(`kind adapter contract: ${adapter.kind}`, () => {
    test("empty() is a Yjs update that opens as a new artifact with a snapshot and an outline", () => {
      const doc = fresh(adapter)
      const snap = adapter.toSnapshot(doc)
      expect(snap.contentType.length).toBeGreaterThan(0)
      expect(snap.bytes).toBeInstanceOf(Uint8Array)
      expect(typeof adapter.outline(doc, {})).toBe("string")
    })
    test("the snapshot is deterministic and survives a copy of the live state", () => {
      const doc = fresh(adapter)
      Effect.runSync(adapter.apply(doc, fixtures.valid, who))
      const copy = new Y.Doc()
      Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc))
      expect(text(adapter.toSnapshot(copy).bytes)).toBe(text(adapter.toSnapshot(doc).bytes))
      expect(text(adapter.toSnapshot(doc).bytes)).toBe(text(adapter.toSnapshot(doc).bytes))
    })
    test("valid ops change the snapshot and report a summary", () => {
      const doc = fresh(adapter)
      const before = text(adapter.toSnapshot(doc).bytes)
      const applied = Effect.runSync(adapter.apply(doc, fixtures.valid, who))
      expect(applied.summary.length).toBeGreaterThan(0)
      expect(text(adapter.toSnapshot(doc).bytes)).not.toBe(before)
    })
    test("a failing batch changes nothing and fails with an OpError", () => {
      const doc = fresh(adapter)
      Effect.runSync(adapter.apply(doc, fixtures.valid, who))
      const before = text(adapter.toSnapshot(doc).bytes)
      const failed = Effect.runSync(Effect.flip(adapter.apply(doc, fixtures.invalid, who)))
      expect(failed).toBeInstanceOf(OpError)
      expect(text(adapter.toSnapshot(doc).bytes)).toBe(before)
    })
    test("fromSnapshot puts a saved version back, over a doc that changed since", () => {
      const doc = fresh(adapter)
      Effect.runSync(adapter.apply(doc, fixtures.valid, who))
      const saved = adapter.toSnapshot(doc)
      const other = fresh(adapter) // another doc: starts from the empty state, so it differs from `saved`
      Effect.runSync(adapter.fromSnapshot(other, saved.bytes, who))
      expect(text(adapter.toSnapshot(other).bytes)).toBe(text(saved.bytes))
      const blank = adapter.toSnapshot(fresh(adapter))
      Effect.runSync(adapter.fromSnapshot(doc, blank.bytes, who)) // and back to the empty one, in place
      expect(text(adapter.toSnapshot(doc).bytes)).toBe(text(blank.bytes))
    })
    test("the outline is capped", () => {
      const doc = fresh(adapter)
      Effect.runSync(adapter.apply(doc, fixtures.valid, who))
      expect(adapter.outline(doc, { maxChars: 40 }).length).toBeLessThanOrEqual(40 + 120)
    })
  })
}
