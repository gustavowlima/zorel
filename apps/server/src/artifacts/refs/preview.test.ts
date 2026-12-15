import { expect, test } from "bun:test"
import { Effect } from "effect"
import type { Principal } from "../service.ts"
import { fakeReader } from "./fake-reader.ts"
import { etagOf, makePreviews, MAX_PREVIEW_BYTES } from "./preview.ts"
import { lru } from "./lru.ts"
import { boardBytes, docBytes } from "./test-fixtures.ts"

const ana: Principal = { type: "person", id: "ana", role: "member" }
const caio: Principal = { type: "person", id: "caio", role: "member" }
const gone = async (e: Effect.Effect<unknown, { why: string }>) => ((await Effect.runPromise(Effect.flip(e))) as { why: string }).why

const make = (extra = {}) => {
  const fake = fakeReader({
    doc: { kind: "document", title: "Plan", readers: ["ana"], versions: { 1: docBytes(), 2: new TextEncoder().encode("v2 text\n") } },
    board: { kind: "board", title: "Flow", readers: ["ana", "caio"], versions: { 1: boardBytes() } },
    binned: { kind: "document", title: "Old", readers: ["ana"], versions: { 1: docBytes() }, trashed: true },
    ...extra
  })
  return { ...fake, previews: makePreviews(fake.reader) }
}

test("the same request twice is the same bytes and etag, read from the store once", async () => {
  const { previews, calls } = make()
  const a = await Effect.runPromise(previews.show(ana, "doc", { w: 480 }))
  const b = await Effect.runPromise(previews.show(ana, "doc", { w: 480 }))
  expect(b.image.svg).toBe(a.image.svg)
  expect(b.etag).toBe(a.etag)
  expect(calls.open).toBe(1)
  expect(a.etag).toBe(etagOf({ id: "doc", title: "Plan" }, 2))
})

test("the cache is keyed by version, target and width", async () => {
  const { previews, calls } = make()
  const show = (o: Parameters<typeof previews.show>[2]) => Effect.runPromise(previews.show(ana, "doc", o))
  const current = await show({ w: 480 })
  const pinned = await show({ w: 480, v: 1 })
  expect(pinned.version).toBe(1)
  expect(pinned.image.svg).not.toBe(current.image.svg)
  await show({ w: 240 })
  await show({ w: 480, target: { kind: "page", id: "p1" }, v: 1 })
  expect(calls.open).toBe(4)
  await show({ w: 480 })
  await show({ w: 480, v: 1 })
  expect(calls.open).toBe(4)
})

test("a cached image is never served to someone who cannot read the source", async () => {
  const { previews } = make()
  await Effect.runPromise(previews.show(ana, "doc", { w: 480 }))
  expect(await gone(previews.show(caio, "doc", { w: 480 }))).toBe("unreadable")
  expect(await gone(previews.show(ana, "ghost", { w: 480 }))).toBe("unreadable")
})

test("why nothing is shown: trashed, a version that is not there, a target that is not there", async () => {
  const { previews } = make()
  expect(await gone(previews.show(ana, "binned", { w: 480 }))).toBe("trashed")
  expect(await gone(previews.show(ana, "doc", { w: 480, v: 9 }))).toBe("version")
  expect(await gone(previews.show(ana, "doc", { w: 480, target: { kind: "section", id: "s9" } }))).toBe("target")
  expect(await gone(previews.show(ana, "board", { w: 480, target: { kind: "frame", id: "zz" } }))).toBe("target")
})

test("a saved version that is too big is not read: a card stands in", async () => {
  const fake = fakeReader({ big: { kind: "board", title: "Huge", readers: ["ana"], versions: { 1: boardBytes() } } })
  const big = { ...fake.reader, open: (...a: Parameters<typeof fake.reader.open>) => Effect.map(fake.reader.open(...a), (o) => ({ ...o, size: MAX_PREVIEW_BYTES + 1 })) }
  const shown = await Effect.runPromise(makePreviews(big).show(ana, "big", { w: 480 }))
  expect(shown.image.svg).toContain("BOARD")
})

test("the lru keeps the most recently used and drops the oldest past its bound", () => {
  const c = lru<number>(2)
  c.set("a", 1)
  c.set("b", 2)
  c.get("a")
  c.set("c", 3)
  expect([c.get("a"), c.get("b"), c.get("c")]).toEqual([1, undefined, 3])
})

test("the preview cache is bounded", async () => {
  const fake = fakeReader({ a: { kind: "sheet", title: "A", readers: ["ana"] }, b: { kind: "sheet", title: "B", readers: ["ana"] } })
  const previews = makePreviews(fake.reader, 1)
  await Effect.runPromise(previews.show(ana, "a", { w: 480 }))
  await Effect.runPromise(previews.show(ana, "b", { w: 480 }))
  const again = await Effect.runPromise(previews.show(ana, "a", { w: 480 }))
  expect(again.image.svg).toContain("A")
})
