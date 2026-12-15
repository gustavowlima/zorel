import { expect, test } from "bun:test"
import { Effect } from "effect"
import { Store } from "../db.ts"
import { backfillExcerpts } from "./excerpt-backfill.ts"

const row = (id: string, kind: "board" | "table", excerpt: string) => ({
  id, kind, title: id, excerpt, ownerType: "person" as const, ownerId: "ana", chatId: null, projectId: null, parentId: null, source: "own" as const, ref: "",
  currentVersion: 0, trashedAt: null, thumbKey: null, workspaceLevel: "none" as const, agentsLevel: "none" as const, createdAt: 1, updatedAt: 1
})

test("a stale excerpt is rewritten once, updatedAt stays, and a second run does nothing", async () => {
  const out = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        yield* store.insertArtifact(row("b1", "board", "<svg>old light preview</svg>"))
        yield* store.insertArtifact(row("t1", "table", ""))
        const d = { store, versionBytes: () => Effect.die("never read: no saved version") }
        const first = yield* backfillExcerpts(d)
        const board = yield* store.artifact("b1")
        const table = yield* store.artifact("t1")
        // Stale again, but the format is already current: nothing runs.
        yield* store.setExcerpt("b1", "stale")
        const second = yield* backfillExcerpts(d)
        return { first, second, board, table, again: yield* store.artifact("b1") }
      }).pipe(Effect.provide(Store.layer(":memory:")))
    )
  )
  expect(out.first).toBe(2)
  expect(out.board!.excerpt).not.toContain("old light preview")
  expect(JSON.parse(out.table!.excerpt)).toHaveProperty("cols")
  expect(out.board!.updatedAt).toBe(1)
  expect(out.table!.updatedAt).toBe(1)
  expect(out.second).toBe(0)
  expect(out.again!.excerpt).toBe("stale")
})
