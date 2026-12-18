import type { ArtifactRef, ResolvedRef } from "@zorel/client"
import { expect, test, vi } from "vitest"

vi.mock("../../../engine", () => ({ engine: { refs: { resolve: vi.fn() } } }))
import { createRefStore } from "../../shared/embed"
import { EmbedStore } from "./embed-source"

const ref = (artifact: string, mode: ArtifactRef["mode"] = "card"): ArtifactRef => ({ artifact, mode })
const flush = () => new Promise((r) => setTimeout(r, 0))
const setup = (answer: (r: ArtifactRef) => ResolvedRef = (r) => ({ ref: r, state: "ok", title: "T", kind: "document", etag: "e", preview: { url: `/p/${r.artifact}`, w: 480, h: 300 } })) => {
  const resolve = vi.fn(async (refs: ReadonlyArray<ArtifactRef>) => refs.map(answer))
  const onChange = vi.fn()
  const image = {} as CanvasImageSource
  const load = vi.fn(async () => image)
  const refs = createRefStore(resolve, { visible: () => true })
  return { resolve, onChange, load, image, source: new EmbedStore(onChange, load, 2, () => refs) }
}

test("embeds are resolved in one call; the snapshot is loading until the answer, then ok", async () => {
  const { source, resolve, onChange } = setup()
  source.watch([ref("a"), ref("b")])
  expect(source.snapshot(ref("a")).state).toBe("loading")
  await flush()
  expect(resolve).toHaveBeenCalledTimes(1)
  expect(source.snapshot(ref("a")).resolved?.title).toBe("T")
  expect(onChange).toHaveBeenCalled()
})

test("the preview loads once, is null meanwhile, and is not asked for a denied embed", async () => {
  const { source, load, image } = setup((r) => (r.artifact === "x" ? { ref: r, state: "denied" } : { ref: r, state: "ok", etag: "e", preview: { url: "/p", w: 1, h: 1 } }))
  source.watch([ref("a"), ref("x")])
  await flush()
  expect(source.preview(ref("a"))).toBeNull()
  expect(source.preview(ref("a"))).toBeNull()
  await flush()
  expect(load).toHaveBeenCalledTimes(1)
  expect(source.preview(ref("a"))).toBe(image)
  expect(source.preview(ref("x"))).toBeNull()
  expect(load).toHaveBeenCalledTimes(1)
})

test("a failed preview is not retried and never throws", async () => {
  const { source } = setup()
  const failing = new EmbedStore(() => {}, vi.fn(async () => { throw new Error("no") }), 2, (source as unknown as { stores: () => never }).stores)
  failing.watch([ref("a")])
  await flush()
  expect(failing.preview(ref("a"))).toBeNull()
  await flush()
  expect(failing.preview(ref("a"))).toBeNull()
})

test("references that leave the board are released", async () => {
  const { source, resolve } = setup()
  source.watch([ref("a")])
  await flush()
  source.watch([])
  source.watch([ref("a")])
  await flush()
  expect(resolve).toHaveBeenCalledTimes(2) // a cached answer is confirmed quietly when it is watched again
})
