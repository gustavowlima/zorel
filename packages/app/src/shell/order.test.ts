import { expect, test } from "vitest"
import { applyPreview, crosses, flip, lifted, mergePlaces, ordered, setMember, stepPreview } from "./order"
import type { Chat, ChatStatus } from "./types"

const chat = (id: string, createdAt: number, position: number | null = null, parentId: string | null = null) =>
  ({ id, title: id, createdAt, position, lastAt: null, parentId, projectId: null }) as unknown as Chat
const status = (chatId: string, state: ChatStatus["state"]) => ({ chatId, state, updatedAt: 0 }) as unknown as ChatStatus

test("whose turn first, then recent, then placed", () => {
  const chats = [chat("old", 1), chat("new", 5), chat("pinned", 0, 1), chat("asks", 0)]
  const statuses = new Map([["asks", status("asks", "waiting")]])
  expect(ordered(chats, statuses).map((c) => c.id)).toEqual(["asks", "new", "old", "pinned"])
})

test("working comes after waiting and before the rest", () => {
  const chats = [chat("a", 3), chat("b", 2), chat("c", 1)]
  const statuses = new Map([["c", status("c", "running")], ["b", status("b", "waiting")]])
  expect(ordered(chats, statuses).map((c) => c.id)).toEqual(["b", "c", "a"])
})

test("a task waiting lifts onto its parent", () => {
  const chats = [chat("parent", 1), chat("task", 2, null, "parent")]
  expect(lifted(chats, new Map([["task", status("task", "waiting")]])).get("parent")?.state).toBe("waiting")
})

test("a drag moves the row next to the target, only in its own group", () => {
  const preview = { group: "g", dragged: "a", target: "c", after: true }
  expect(applyPreview(preview, "g", ["a", "b", "c"])).toEqual(["b", "c", "a"])
  expect(applyPreview({ ...preview, after: false }, "g", ["a", "b", "c"])).toEqual(["b", "a", "c"])
  expect(applyPreview(preview, "other", ["a", "b", "c"])).toEqual(["a", "b", "c"])
})

test("a row moves only once the pointer passes the target's middle in the direction of travel", () => {
  const order = ["a", "b", "c"]
  expect(crosses(order, "a", "b", false)).toBe(false)
  expect(crosses(order, "a", "b", true)).toBe(true)
  expect(crosses(order, "c", "b", false)).toBe(true)
  expect(crosses(order, "c", "b", true)).toBe(false)
})

test("Alt and an arrow steps a row past its neighbour, and stops at the ends", () => {
  expect(stepPreview("g", ["a", "b"], "a", true)).toEqual({ group: "g", dragged: "a", target: "b", after: true })
  expect(stepPreview("g", ["a", "b"], "a", false)).toBeUndefined()
})

test("a place missing from the saved order lands after its default predecessor", () => {
  const defaults = ["home", "tasks", "agenda", "inbox", "agents"]
  expect(mergePlaces(["home", "inbox", "agents", "gone"], defaults)).toEqual(defaults)
  expect(mergePlaces([], defaults)).toEqual(defaults)
})

test("a set flips or is set outright", () => {
  expect(flip(["a"], "a")).toEqual([])
  expect(flip([], "a")).toEqual(["a"])
  expect(setMember(["a"], "a", true)).toEqual(["a"])
  expect(setMember(["a"], "b", false)).toEqual(["a"])
})
