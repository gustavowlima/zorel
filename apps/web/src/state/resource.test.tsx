import { act, renderHook, waitFor } from "@testing-library/react"
import { expect, test, vi } from "vitest"

let push: (item: { list: string }) => void = () => {}
let stopped = 0
vi.mock("../engine", () => ({
  engine: {
    changes: (onChange: (item: { list: string }) => void) => {
      push = onChange
      return () => {
        stopped++
      }
    }
  }
}))

import { useResource } from "./resource"

test("it loads, then loads again when a list it reads changes, and not for another list", async () => {
  let n = 0
  const load = vi.fn(async () => ++n)
  const { result, unmount } = renderHook(() => useResource(load, ["agents"]))
  expect(result.current.state.kind).toBe("loading")
  await waitFor(() => expect(result.current.state).toEqual({ kind: "ready", data: 1, reloading: false }))
  act(() => push({ list: "chats" }))
  expect(load).toHaveBeenCalledTimes(1)
  act(() => push({ list: "agents" }))
  await waitFor(() => expect(result.current.state).toEqual({ kind: "ready", data: 2, reloading: false }))
  unmount()
  expect(stopped).toBe(1)
})

test("a failed read says so", async () => {
  const { result } = renderHook(() => useResource(async () => Promise.reject(new Error("down"))))
  await waitFor(() => expect(result.current.state).toEqual({ kind: "failed", message: "down" }))
})

test.each(["503 Service Unavailable: service unavailable", "service unavailable", "lost the connection to the engine"])("an engine still starting (%s) is asked once more", async (message) => {
  vi.useFakeTimers()
  try {
    const load = vi.fn(async () => "up").mockRejectedValueOnce(new Error(message))
    const { result } = renderHook(() => useResource(load))
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(result.current.state.kind).toBe("loading")
    await act(() => vi.advanceTimersByTimeAsync(600))
    expect(result.current.state).toEqual({ kind: "ready", data: "up", reloading: false })
  } finally {
    vi.useRealTimers()
  }
})

test("an engine out of reach leaves what was on screen; a refusal takes it away", async () => {
  vi.useFakeTimers()
  try {
    let answer: () => Promise<string> = async () => "chats"
    const { result } = renderHook(() => useResource(() => answer(), [], "kept"))
    await act(() => vi.advanceTimersByTimeAsync(0))
    answer = async () => Promise.reject(new Error("502 Bad Gateway"))
    act(() => result.current.reload())
    await act(() => vi.advanceTimersByTimeAsync(5_000))
    expect(result.current.state).toEqual({ kind: "ready", data: "chats", reloading: false })
    expect(renderHook(() => useResource(() => answer(), [], "kept")).result.current.state.kind).toBe("ready") // another screen too
    answer = async () => Promise.reject(new Error('{"_tag":"Forbidden"}'))
    act(() => result.current.reload())
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.state.kind).toBe("failed")
  } finally {
    vi.useRealTimers()
  }
})

test("an engine that stays down fails after that one retry, and a refusal is never asked again", async () => {
  vi.useFakeTimers()
  try {
    const down = vi.fn(async () => Promise.reject(new Error("503 Service Unavailable: service unavailable")))
    const refused = vi.fn(async () => Promise.reject(new Error('{"_tag":"Forbidden"}')))
    const first = renderHook(() => useResource(down))
    const second = renderHook(() => useResource(refused))
    await act(() => vi.advanceTimersByTimeAsync(10_000))
    expect([first.result.current.state.kind, down.mock.calls.length]).toEqual(["failed", 2])
    expect([second.result.current.state.kind, refused.mock.calls.length]).toEqual(["failed", 1])
  } finally {
    vi.useRealTimers()
  }
})

test("returning to a screen shows its cached data while a fresh read runs", async () => {
  const load = vi.fn(async () => "first result")
  const first = renderHook(() => useResource(load, [], "test.return"))
  await waitFor(() => expect(first.result.current.state).toMatchObject({ kind: "ready", data: "first result" }))
  first.unmount()

  let complete!: (value: string) => void
  load.mockImplementation(() => new Promise((resolve) => { complete = resolve }))
  const returned = renderHook(() => useResource(load, [], "test.return"))
  expect(returned.result.current.state).toEqual({ kind: "ready", data: "first result", reloading: true })
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
  await act(async () => complete("fresh result"))
  expect(returned.result.current.state).toEqual({ kind: "ready", data: "fresh result", reloading: false })
  returned.unmount()
})

test("a different query never renders a previous query's data, and an old request cannot replace it", async () => {
  const replies = new Map<string, (value: string) => void>()
  const load = (key: string) => new Promise<string>((resolve) => { replies.set(key, resolve) })
  const { result, rerender, unmount } = renderHook(({ key }) => useResource(() => load(key), [], `test.query:${key}`), {
    initialProps: { key: "a" }
  })
  await waitFor(() => expect(replies.has("a")).toBe(true))
  rerender({ key: "b" })
  expect(result.current.state.kind).toBe("loading")
  await waitFor(() => expect(replies.has("b")).toBe(true))
  await act(async () => replies.get("b")?.("the new query"))
  await act(async () => replies.get("a")?.("the previous query"))
  expect(result.current.state).toMatchObject({ kind: "ready", data: "the new query" })
  unmount()
})

test("a saved change wins over a revalidation already in flight", async () => {
  let complete!: (value: string) => void
  const load = () => new Promise<string>((resolve) => { complete = resolve })
  const { result, unmount } = renderHook(() => useResource(load, [], "test.write"))
  await waitFor(() => expect(typeof complete).toBe("function"))
  act(() => result.current.setData("saved"))
  await act(async () => complete("old server answer"))
  expect(result.current.state).toEqual({ kind: "ready", data: "saved", reloading: false })
  unmount()
})
