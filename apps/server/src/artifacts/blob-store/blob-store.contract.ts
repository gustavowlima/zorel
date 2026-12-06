// The suite every BlobStore implementation passes (Liskov): disk and S3 (against the fake in s3-fake.ts). Not a test file by
// itself; an implementation's own *.test.ts calls `blobStoreContract`.
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import type { BlobStoreShape } from "./blob-store.ts"

const bytes = (s: string) => new TextEncoder().encode(s)
const sha = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex")
const stream = (parts: ReadonlyArray<string>) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(bytes(p))
      c.close()
    }
  })
const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(Effect.result(e))
const ok = async <A, E>(e: Effect.Effect<A, E>) => {
  const r = await run(e)
  if (r._tag === "Failure") throw new Error(`failed: ${JSON.stringify(r.failure)}`)
  return r.success
}
const failure = async <A, E>(e: Effect.Effect<A, E>) => {
  const r = await run(e)
  if (r._tag === "Success") throw new Error("expected a failure")
  return (r.failure as { _tag: string })._tag
}

export const blobStoreContract = (name: string, make: () => BlobStoreShape) =>
  describe(`BlobStore contract: ${name}`, () => {
    test("put streams, reports size and sha256, get returns the bytes", async () => {
      const s = make()
      const stored = await ok(s.put("w/a1/v1", stream(["hello ", "world"]), { maxBytes: 100 }))
      expect(stored).toEqual({ size: 11, sha256: sha("hello world") })
      const got = await ok(s.get("w/a1/v1"))
      expect(got.size).toBe(11)
      expect(await new Response(got.body).text()).toBe("hello world")
    })
    test("a range returns exactly those bytes", async () => {
      const s = make()
      await ok(s.put("w/a1/v1", bytes("0123456789"), { maxBytes: 100 }))
      expect(await new Response((await ok(s.get("w/a1/v1", { start: 2, end: 4 }))).body).text()).toBe("234")
    })
    test("a wrong declared size or sha256 is refused and nothing is stored", async () => {
      const s = make()
      expect(await failure(s.put("w/a1/v1", bytes("abc"), { maxBytes: 100, size: 4 }))).toBe("BlobMismatch")
      expect(await failure(s.put("w/a1/v1", bytes("abc"), { maxBytes: 100, sha256: sha("abd") }))).toBe("BlobMismatch")
      expect(await failure(s.head("w/a1/v1"))).toBe("BlobNotFound")
      await ok(s.put("w/a1/v1", bytes("abc"), { maxBytes: 100, size: 3, sha256: sha("abc") }))
    })
    test("over the cap stops while streaming and leaves nothing", async () => {
      const s = make()
      expect(await failure(s.put("w/a1/v1", stream(["aaaa", "bbbb", "cccc"]), { maxBytes: 6 }))).toBe("BlobTooLarge")
      expect(await failure(s.head("w/a1/v1"))).toBe("BlobNotFound")
      expect(await ok(s.list(""))).toEqual([])
    })
    test("head, delete and list", async () => {
      const s = make()
      await ok(s.put("w/a1/v1", bytes("x"), { maxBytes: 10 }))
      await ok(s.put("w/a1/v2", bytes("yy"), { maxBytes: 10 }))
      await ok(s.put("w/a2/v1", bytes("z"), { maxBytes: 10 }))
      expect(await ok(s.head("w/a1/v2"))).toMatchObject({ size: 2 })
      expect((await ok(s.head("w/a1/v2"))).modifiedAt).toBeGreaterThan(Date.now() - 3_600_000)
      expect([...(await ok(s.list("w/a1")))].sort()).toEqual(["w/a1/v1", "w/a1/v2"])
      await ok(s.delete("w/a1/v1"))
      await ok(s.delete("w/a1/v1")) // deleting what is not there is fine
      expect(await failure(s.get("w/a1/v1"))).toBe("BlobNotFound")
      expect(await ok(s.list("w/nothing"))).toEqual([])
    })
    test("a key that is not a server-made id is refused", async () => {
      const s = make()
      for (const key of ["", "../x", "a/../b", "/abs", "a//b", "a\\b", "C:/x", "a/.", "a/..", ".tmp/x"])
        expect(await failure(s.put(key, bytes("x"), { maxBytes: 10 }))).toBe("BlobBadKey")
    })
    test("a new object over an existing key replaces it whole (the rename works where the target exists)", async () => {
      const s = make()
      await ok(s.put("w/a1/v1", bytes("first"), { maxBytes: 10 }))
      await ok(s.put("w/a1/v1", bytes("2nd"), { maxBytes: 10 }))
      expect(await new Response((await ok(s.get("w/a1/v1"))).body).text()).toBe("2nd")
    })
  })
