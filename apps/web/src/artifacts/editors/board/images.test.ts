import { expect, test, vi } from "vitest"
import { ImageStore, fitSize, isImageFile, thumbWidthFor } from "./images"

const bmp = () => ({ close: vi.fn() }) as unknown as ImageBitmap
const flush = () => new Promise((r) => setTimeout(r, 0))

test.each([[1, 96], [96, 96], [97, 480], [480, 480], [481, 960], [4000, 960]])("%d px wants the %d thumbnail", (px, want) => expect(thumbWidthFor(px)).toBe(want))

test("fitSize keeps the proportions, never scales up, and has a default for unknown sizes", () => {
  expect(fitSize(960, 480)).toEqual({ w: 480, h: 240 })
  expect(fitSize(100, 50)).toEqual({ w: 100, h: 50 })
  expect(fitSize(0, 0)).toEqual({ w: 240, h: 180 })
})

test("image files only, not empty, not over the cap", () => {
  expect(isImageFile({ type: "image/png", size: 10 })).toBe(true)
  expect(isImageFile({ type: "text/plain", size: 10 })).toBe(false)
  expect(isImageFile({ type: "image/png", size: 0 })).toBe(false)
  expect(isImageFile({ type: "image/png", size: 21 * 1024 * 1024 })).toBe(false)
})

test("a bitmap is null while it loads, then drawn; it loads once however often it is asked", async () => {
  const onLoad = vi.fn()
  const load = vi.fn(async () => bmp())
  const store = new ImageStore(onLoad, load)
  expect(store.bitmap("a", 200)).toBeNull()
  expect(store.bitmap("a", 200)).toBeNull()
  expect(load).toHaveBeenCalledTimes(1)
  await flush()
  expect(onLoad).toHaveBeenCalledTimes(1)
  expect(store.bitmap("a", 200)).not.toBeNull()
  expect(load).toHaveBeenCalledTimes(1)
})

test("zooming in fetches the bigger thumbnail and keeps the small one on screen meanwhile", async () => {
  const sizes: number[] = []
  const store = new ImageStore(() => {}, async (_id, w) => (sizes.push(w), bmp()))
  store.bitmap("a", 200)
  await flush()
  const small = store.bitmap("a", 700)
  expect(small).not.toBeNull()
  await flush()
  expect(sizes).toEqual([480, 960])
  expect(store.bitmap("a", 100)).not.toBeNull() // a smaller need never refetches
  expect(sizes).toHaveLength(2)
})

test("a failed load is remembered, reported once, and not retried", async () => {
  const onLoad = vi.fn()
  const load = vi.fn(async () => { throw new Error("404") })
  const store = new ImageStore(onLoad, load)
  expect(store.bitmap("gone", 200)).toBeNull()
  await flush()
  expect(store.failed("gone")).toBe(true)
  expect(store.bitmap("gone", 200)).toBeNull()
  expect(load).toHaveBeenCalledTimes(1)
  expect(onLoad).toHaveBeenCalledTimes(1)
})

test("the least recently used bitmap is closed when the cap is passed", async () => {
  const made: Record<string, ImageBitmap> = {}
  const store = new ImageStore(() => {}, async (id) => (made[id] = bmp()), 2)
  for (const id of ["a", "b"]) { store.bitmap(id, 200); await flush() }
  store.bitmap("a", 200) // a is now the freshest
  store.bitmap("c", 200)
  await flush()
  expect((made.b as unknown as { close: ReturnType<typeof vi.fn> }).close).toHaveBeenCalled()
  expect((made.a as unknown as { close: ReturnType<typeof vi.fn> }).close).not.toHaveBeenCalled()
})
