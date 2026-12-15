// An in-memory ArtifactReader for the refs tests: who may read what is a plain set, so each state of a reference is one line.
import { type ArtifactKind, type ArtifactMeta, ArtifactNotFound } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import type { PreviewReader } from "./preview.ts"

export interface FakeItem {
  readonly kind: ArtifactKind
  readonly title: string
  readonly readers: ReadonlyArray<string>
  /** Saved bytes by version number; the current version is the highest. */
  readonly versions?: Readonly<Record<number, Uint8Array>>
  readonly trashed?: boolean
}

export const fakeReader = (items: Record<string, FakeItem>) => {
  const calls = { open: 0, get: 0 }
  const metaOf = (id: string, it: FakeItem): ArtifactMeta => ({
    id, kind: it.kind, title: it.title, excerpt: "", ownerType: "person", ownerId: "ana", chatId: null, projectId: null, source: "own",
    currentVersion: Math.max(0, ...Object.keys(it.versions ?? {}).map(Number)), trashedAt: it.trashed ? 5 : null, hasThumb: false, access: "view", createdAt: 1, updatedAt: 1000
  })
  const readable = (who: { id: string }, id: string) => {
    const it = items[id]
    return it && it.readers.includes(who.id) ? it : undefined
  }
  const reader: PreviewReader = {
    get: (who, id) => {
      calls.get++
      const it = readable(who, id)
      return it ? Effect.succeed(metaOf(id, it)) : Effect.fail(new ArtifactNotFound())
    },
    version: (who, id, n) => {
      const it = readable(who, id)
      const bytes = it?.versions?.[n]
      return bytes ? Effect.succeed({ n, name: null, contentType: "x", size: bytes.length, sha256: "h", authorType: "person" as const, authorId: "ana", runId: null, createdAt: 1 }) : Effect.fail(new ArtifactNotFound())
    },
    open: (who, id, n) => {
      calls.open++
      const it = readable(who, id)
      const meta = it && metaOf(id, it)
      const bytes = it?.versions?.[n ?? meta!.currentVersion]
      return !it || !bytes
        ? Effect.fail(new ArtifactNotFound())
        : Effect.succeed({ meta: meta!, contentType: "x", size: bytes.length, etag: "e", name: it.title, body: () => Effect.succeed(new Blob([bytes as Uint8Array<ArrayBuffer>])) })
    }
  }
  return { reader, calls, items }
}
