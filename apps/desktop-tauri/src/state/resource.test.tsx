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
