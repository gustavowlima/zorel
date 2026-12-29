import { expect, test } from "vitest"
import { applyPreview, dropAt, flip, lifted, listed, mergePlaces, ordered, setMember, stepPreview } from "./order"
import { chat as makeChat, status as makeStatus } from "./test-support"
import type { ChatStatus } from "./types"

const chat = (id: string, createdAt: number, position: number | null = null, parentId: string | null = null) =>
  makeChat(id, id, { createdAt, position, parentId })
const status = (chatId: string, state: ChatStatus["state"]) => makeStatus(chatId, state)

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

test("the gap under the pointer: past a row's middle is after it", () => {
  const rows = [{ top: 0, bottom: 20 }, { top: 20, bottom: 40 }]
  expect([-5, 9, 11, 29, 31, 99].map((y) => dropAt(rows, y))).toEqual([0, 0, 1, 1, 2, 2])
})

test("a group lists what is pinned, then the first few; hidden rows wait, unless one must show", () => {
  const ids = ["a", "b", "c", "d", "e"]
  const list = (over = {}) => listed(ids, { pinned: [], hidden: [], limit: 2, must: () => false, ...over })
  expect(list()).toEqual({ pinned: [], rest: ["a", "b"], more: ["c", "d", "e"] })
  expect(list({ pinned: ["e", "gone"], hidden: ["a"] })).toEqual({ pinned: ["e"], rest: ["b", "c"], more: ["d", "a"] })
  expect(list({ hidden: ["a"], must: (id: string) => id === "a" || id === "e" })).toEqual({ pinned: [], rest: ["b", "c", "e", "a"], more: ["d"] })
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
