import { afterAll, expect, test } from "bun:test"
import { Effect } from "effect"
import { blobStoreContract } from "./blob-store.contract.ts"
import { s3BlobStore } from "./s3.ts"
import { startS3Fake } from "./s3-fake.ts"

const fake = startS3Fake()
afterAll(() => fake.stop())
// Every test starts from an empty bucket.
const make = () => {
  fake.objects.clear()
  return s3BlobStore({ endpoint: fake.endpoint, bucket: fake.bucket, accessKeyId: "k", secretAccessKey: "s" })
}
blobStoreContract("s3 (fake)", make)

test("s3: a body over the part size goes up as a multipart upload and reads back whole", async () => {
  const s = make()
  const big = new Uint8Array(11 * 1024 * 1024).map((_, i) => i % 251)
  const stored = await Effect.runPromise(s.put("w/a1/v1", big, { maxBytes: 50 * 1024 * 1024 }))
  expect(stored.size).toBe(big.byteLength)
  expect(fake.requests.some((r) => r.includes("uploadId"))).toBe(true)
  const got = await Effect.runPromise(s.get("w/a1/v1", { start: 5_000_000, end: 5_000_009 }))
  expect([...new Uint8Array(await new Response(got.body).arrayBuffer())]).toEqual([...big.slice(5_000_000, 5_000_010)])
})

test("s3: a failing store reports a short code that names neither the endpoint nor the credentials", async () => {
  const s = s3BlobStore({ endpoint: fake.endpoint, bucket: "other-bucket", accessKeyId: "AKIDSECRETID", secretAccessKey: "topsecret" })
  const r = await Effect.runPromise(Effect.result(s.head("w/a1/v1")))
  expect(r._tag).toBe("Failure")
  const text = JSON.stringify(r)
  expect(text).not.toContain(fake.endpoint)
  expect(text).not.toContain("AKIDSECRETID")
  expect(text).not.toContain("topsecret")
})

test("s3: reading a range never hands out a presigned redirect", async () => {
  const s = make()
  await Effect.runPromise(s.put("w/a1/v1", new TextEncoder().encode("0123456789"), { maxBytes: 100 }))
  const got = await Effect.runPromise(s.get("w/a1/v1", { start: 0, end: 3 }))
  const res = new Response(got.body)
  expect(res.status).toBe(200)
  expect(await res.text()).toBe("0123")
})
