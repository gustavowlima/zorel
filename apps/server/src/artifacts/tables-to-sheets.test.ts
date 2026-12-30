import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readWorkbook } from "@zorel/sheet-core/yjs"
import { Effect } from "effect"
import * as Y from "yjs"
import { Store } from "../db"
import { singleBackend } from "./blob-store/blob-store"
import { diskBlobStore } from "./blob-store/disk"
import type { Deps } from "./deps"
import { workbookOfSnapshot } from "./kinds/sheet"
import type { NewArtifactRow } from "./repo"
import { tablesToSheets } from "./tables-to-sheets"

const root = mkdtempSync(join(tmpdir(), "zorel-tables-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const row = (id: string, more: Partial<NewArtifactRow> = {}): NewArtifactRow => ({ id, kind: "table" as never, title: id, ownerType: "person", ownerId: "ana", source: "own", createdAt: 1, updatedAt: 1, ...more })
const file = JSON.stringify({ format: "zorel-table", version: 1, fields: [{ id: "f1", name: "Name", type: "text" }], views: [], records: [{ id: "r1", cells: { f1: "Saved" } }] })

/** The doc the table editor kept: maps in lists, one `c:` key per cell. */
const liveTable = () => {
  const doc = new Y.Doc()
  const field = new Y.Map<unknown>(Object.entries({ id: "f1", name: "Paid", type: "checkbox" }))
  doc.getArray("fields").push([field])
  doc.getMap("records").set("r1", new Y.Map<unknown>([["createdAt", 1], ["c:f1", true]]))
  doc.getArray("recordOrder").push(["r1"])
  return Y.encodeStateAsUpdate(doc)
}

test("tables become sheets at start: live, saved only, in the trash and inside a document, with their comments; a second run finds none", async () => {
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        const blobs = singleBackend(diskBlobStore(join(root, "artifacts")))
        const d: Deps = { store, blobs, dataDir: root, chatRoot: () => Effect.succeed(undefined) }
        const bytes = new TextEncoder().encode(file)
        const version = (id: string) =>
          Effect.gen(function* () {
            const put = yield* blobs.of("disk").put(`w/${id}/v1`, bytes, { maxBytes: 1e6 })
            yield* store.addArtifactVersion({ artifactId: id, n: 1, storage: "disk", blobKey: `w/${id}/v1`, contentType: "application/json", size: put.size, sha256: put.sha256, authorType: "person", authorId: "ana", createdAt: 1 }, { currentVersion: 1 })
          })
        yield* store.insertArtifact(row("live"))
        yield* version("live")
        yield* store.liveAppend("live", liveTable(), 1)
        yield* store.insertArtifact(row("trashed", { trashedAt: 5, parentId: "doc" }))
        yield* version("trashed")
        yield* store.insertArtifact(row("lost", { currentVersion: 3 })) // its bytes do not answer
        yield* store.insertArtifact(row("new"))
        const comment = (id: string, anchor: object) =>
          store.insertCommentThread({ id, artifactId: "live", anchor: JSON.stringify(anchor), anchorKey: "old", authorType: "person", authorId: "ana", createdAt: 1, lastAt: 1 }, { id: `c-${id}`, threadId: id, artifactId: "live", authorType: "person", authorId: "ana", body: "hi", createdAt: 1, editedAt: null }, [])
        yield* comment("t1", { kind: "table", v: 1, record: "r1", field: "f1", quote: "yes" })
        yield* comment("t2", { kind: "table", v: 1, record: "gone" })

        expect(yield* tablesToSheets(d)).toBe(4)
        for (const id of ["live", "trashed", "lost", "new"]) expect((yield* store.artifact(id))!.kind).toBe("sheet")
        const live = (yield* store.artifact("live"))!
        expect([live.updatedAt, live.currentVersion, live.excerpt]).toEqual([1, 1, '[["Paid"],["✓"]]'])
        const saved = yield* store.liveLoad("live")
        expect(saved.updates).toEqual([])
        const doc = new Y.Doc()
        Y.applyUpdate(doc, saved.state!)
        expect(readWorkbook(doc).tabs.table!.cells["r1:f1"]).toEqual({ v: true, s: "k=check" })
        expect((yield* store.threadAnchors("live")).map((t) => JSON.parse(t.anchor)).sort((a, b) => (a.row < b.row ? -1 : 1))).toEqual([
          { kind: "sheet", v: 1, tab: "table", row: "gone", col: "gone" },
          { kind: "sheet", v: 1, tab: "table", row: "r1", col: "f1", quote: "yes" }
        ])
        expect((yield* store.artifact("trashed"))!.excerpt).toBe('[["Name"],["Saved"]]')
        expect((yield* store.liveLoad("trashed")).state).toBeUndefined()
        expect(workbookOfSnapshot(bytes)!.tabs.table!.cells["r1:f1"]).toEqual({ v: "Saved" }) // what a room opens it from
        expect(yield* tablesToSheets(d)).toBe(0)
      }).pipe(Effect.provide(Store.layer(":memory:")))
    )
  )
})
