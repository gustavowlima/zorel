import { expect, test } from "bun:test"
import { countsFor } from "./folder-count.ts"

test("a folder the caller cannot open gets no count and an empty one gets zero", async () => {
  const { Effect } = await import("effect")
  const seen = { all: [{ id: "a", parentId: null }, { id: "b", parentId: null }], visible: new Set(["a", "b"]), access: new Map([["a", "edit"], ["b", "none"]]), shares: [] } as never
  const d = { store: { artifactsInFolders: () => Effect.succeed([]), artifactSharesOf: () => Effect.succeed(new Map()) } } as never
  const counts = await Effect.runPromise(countsFor(d, { type: "person", id: "x", role: "member" }, seen))
  expect(counts.get("a")).toBe(0)
  expect(counts.has("b")).toBe(false)
})
