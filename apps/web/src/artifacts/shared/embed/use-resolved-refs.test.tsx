import { act, cleanup, renderHook } from "@testing-library/react"
import type { ArtifactRef, ResolvedRef } from "@zorel/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.mock("../../../engine", () => ({ engine: { refs: { resolve: vi.fn() } } }))
import { createRefStore, LIVE_INTERVAL_MS, MAX_PER_CALL, PUSH_COALESCE_MS, type PushFn, useResolvedRef } from "./use-resolved-refs"

const ref = (artifact: string, mode: ArtifactRef["mode"] = "card"): ArtifactRef => ({ artifact, mode })
const ok = (r: ArtifactRef, etag = "e1"): ResolvedRef => ({ ref: r, state: "ok", title: r.artifact, etag })
const fake = () => vi.fn(async (refs: ReadonlyArray<ArtifactRef>): Promise<ResolvedRef[]> => refs.map((r) => ok(r)))
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0) })

beforeEach(() => vi.useFakeTimers())
afterEach(() => { cleanup(); vi.useRealTimers() })

test("references asked in the same tick go out as one call, and the same one is asked once", async () => {
  const resolve = fake()
  const store = createRefStore(resolve)
  const a = renderHook(() => useResolvedRef(ref("a"), store))
  const b = renderHook(() => useResolvedRef(ref("b"), store))
  const a2 = renderHook(() => useResolvedRef(ref("a"), store))
  expect(a.result.current.state).toBe("loading")
  await settle()
  expect(resolve).toHaveBeenCalledTimes(1)
  expect(resolve.mock.calls[0]![0].map((r) => r.artifact)).toEqual(["a", "b"])
  expect([a, b, a2].map((h) => h.result.current.state)).toEqual(["ok", "ok", "ok"])
  expect(a.result.current.resolved?.title).toBe("a")
})

test("more than 50 references are split into calls of 50", async () => {
  const resolve = fake()
  const store = createRefStore(resolve)
  for (let i = 0; i < MAX_PER_CALL + 5; i++) store.subscribe(ref(`r${i}`), () => {})
  await settle()
  expect(resolve.mock.calls.map((c) => c[0].length)).toEqual([MAX_PER_CALL, 5])
})

test("a cached answer is shown at once on a new mount and confirmed quietly", async () => {
  const resolve = fake()
  const store = createRefStore(resolve)
  renderHook(() => useResolvedRef(ref("a"), store)).unmount()
  await settle()
  const again = renderHook(() => useResolvedRef(ref("a"), store))
  expect(again.result.current.state).toBe("ok")
  await settle()
  expect(resolve).toHaveBeenCalledTimes(2)
})

test("same etag keeps the same object (no redraw); a new etag replaces it", async () => {
  let etag = "e1"
  const resolve = vi.fn(async (refs: ReadonlyArray<ArtifactRef>) => refs.map((r) => ok(r, etag)))
  const store = createRefStore(resolve)
  const h = renderHook(() => useResolvedRef(ref("a", "live"), store))
  await settle()
  const first = h.result.current.resolved
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS) })
  expect(resolve).toHaveBeenCalledTimes(2)
  expect(h.result.current.resolved).toBe(first)
  etag = "e2"
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS) })
  expect(h.result.current.resolved?.etag).toBe("e2")
})

test("the interval serves live references only and pauses while the page is hidden; focus asks for all", async () => {
  const resolve = fake()
  let visible = true
  const store = createRefStore(resolve, { visible: () => visible })
  renderHook(() => useResolvedRef(ref("card"), store))
  renderHook(() => useResolvedRef(ref("live", "live"), store))
  await settle()
  resolve.mockClear()
  visible = false
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS) })
  expect(resolve).not.toHaveBeenCalled()
  visible = true
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS) })
  expect(resolve.mock.calls[0]![0].map((r) => r.artifact)).toEqual(["live"])
  await act(async () => { window.dispatchEvent(new Event("focus")); await vi.advanceTimersByTimeAsync(0) })
  expect(resolve.mock.calls[1]![0].map((r) => r.artifact).sort()).toEqual(["card", "live"])
})

test("a failed call is `unreachable`; retry shows loading and asks again; a failed revalidation keeps the answer", async () => {
  const resolve = vi.fn<(refs: ReadonlyArray<ArtifactRef>) => Promise<ResolvedRef[]>>().mockRejectedValueOnce(new Error("down"))
  resolve.mockImplementation(async (refs) => refs.map((r) => ok(r)))
  const store = createRefStore(resolve)
  const h = renderHook(() => useResolvedRef(ref("a", "live"), store))
  await settle()
  expect(h.result.current.state).toBe("unreachable")
  act(() => h.result.current.retry())
  expect(h.result.current.state).toBe("loading")
  await settle()
  expect(h.result.current.state).toBe("ok")
  resolve.mockRejectedValueOnce(new Error("down"))
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS) })
  expect(h.result.current.state).toBe("ok")
})

test("an answer missing for a reference is unreachable; denied and not_found pass through", async () => {
  const resolve = vi.fn(async (refs: ReadonlyArray<ArtifactRef>): Promise<ResolvedRef[]> => refs.filter((r) => r.artifact !== "gone").map((r) => ({ ref: r, state: r.artifact === "locked" ? "denied" : "not_found" })))
  const store = createRefStore(resolve)
  const a = renderHook(() => useResolvedRef(ref("locked"), store))
  const b = renderHook(() => useResolvedRef(ref("nf"), store))
  const c = renderHook(() => useResolvedRef(ref("gone"), store))
  await settle()
  expect([a, b, c].map((h) => h.result.current.state)).toEqual(["denied", "not_found", "unreachable"])
})

test("unmounting before the answer is safe, and stops the timers and the focus listener", async () => {
  const resolve = fake()
  const store = createRefStore(resolve)
  const h = renderHook(() => useResolvedRef(ref("a", "live"), store))
  h.unmount()
  await settle()
  resolve.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS * 2); window.dispatchEvent(new Event("focus")) })
  expect(resolve).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

const pushed = () => {
  let send: (id: string) => void = () => {}
  let stops = 0
  const push: PushFn = (on) => { send = on; return () => { stops++ } }
  return { push, emit: (id: string) => send(id), stops: () => stops }
}
const visible = { visible: () => true }

test("a push event re-resolves only the live references of that artifact, coalesced; card ones and others stay", async () => {
  const resolve = fake()
  const p = pushed()
  const store = createRefStore(resolve, visible, p.push)
  renderHook(() => useResolvedRef(ref("a", "live"), store))
  renderHook(() => useResolvedRef(ref("b", "live"), store))
  renderHook(() => useResolvedRef(ref("c", "card"), store))
  await settle()
  resolve.mockClear()
  p.emit("a"); p.emit("a"); p.emit("c")
  await act(async () => { await vi.advanceTimersByTimeAsync(PUSH_COALESCE_MS) })
  expect(resolve).toHaveBeenCalledTimes(1)
  expect(resolve.mock.calls[0]![0].map((r) => r.artifact)).toEqual(["a"])
})

test("with the push up the 30 s poll does not run; after a failed call it takes over until one succeeds", async () => {
  const resolve = fake()
  const store = createRefStore(resolve, visible, pushed().push)
  renderHook(() => useResolvedRef(ref("a", "live"), store))
  await settle()
  resolve.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS) })
  expect(resolve).not.toHaveBeenCalled()
  resolve.mockRejectedValueOnce(new Error("down"))
  window.dispatchEvent(new Event("focus"))
  await settle()
  resolve.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS) })
  expect(resolve).toHaveBeenCalledTimes(1) // the fallback poll
  resolve.mockClear()
  await act(async () => { await vi.advanceTimersByTimeAsync(LIVE_INTERVAL_MS) })
  expect(resolve).not.toHaveBeenCalled() // answered again: the push is trusted again
})

test("an update that arrives while a call is in flight is asked again; the push stops with the last embed", async () => {
  let release: () => void = () => {}
  const resolve = vi.fn((refs: ReadonlyArray<ArtifactRef>) => new Promise<ResolvedRef[]>((done) => { release = () => done(refs.map((r) => ok(r))) }))
  const p = pushed()
  const store = createRefStore(resolve, visible, p.push)
  const h = renderHook(() => useResolvedRef(ref("a", "live"), store))
  await settle()
  p.emit("a")
  await act(async () => { await vi.advanceTimersByTimeAsync(PUSH_COALESCE_MS) })
  expect(resolve).toHaveBeenCalledTimes(1)
  release()
  await settle()
  expect(resolve).toHaveBeenCalledTimes(2)
  release()
  await settle()
  h.unmount()
  expect(p.stops()).toBe(1)
})

test("refresh asks again at once, keeping the answer shown, even for a card", async () => {
  const resolve = fake()
  const store = createRefStore(resolve)
  const h = renderHook(() => useResolvedRef(ref("a", "card"), store))
  await settle()
  resolve.mockClear()
  act(() => h.result.current.refresh())
  expect(h.result.current.state).toBe("ok")
  await settle()
  expect(resolve).toHaveBeenCalledTimes(1)
})
