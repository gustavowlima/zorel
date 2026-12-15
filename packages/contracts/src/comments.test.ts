import { expect, test } from "bun:test"
import { Schema } from "effect"
import { Anchor, CommentFailure, Thread } from "./comments.ts"
import { ListChanged, ThreadsChanged } from "./events.ts"

const decode = <S extends Schema.Top & { readonly DecodingServices: never }>(s: S, v: unknown) => Schema.decodeUnknownOption(s)(v)._tag === "Some"

test("an anchor is one of the four kinds, and anything else is refused", () => {
  expect(decode(Anchor, { kind: "document", v: 1, block: "b1" })).toBe(true)
  expect(decode(Anchor, { kind: "board", v: 1, element: "e1", point: { x: 1, y: 2 } })).toBe(true)
  expect(decode(Anchor, { kind: "sheet", v: 1, tab: "t", row: "r", col: "c" })).toBe(true)
  expect(decode(Anchor, { kind: "table", v: 1, record: "r" })).toBe(true)
  expect(decode(Anchor, { kind: "board", v: 1, point: { x: Number.POSITIVE_INFINITY, y: 0 } })).toBe(false)
  expect(decode(Anchor, { kind: "map", v: 1 })).toBe(false)
  expect(decode(Anchor, { kind: "board" })).toBe(false)
})

test("a thread view needs its comments and a status of open or resolved", () => {
  const author = { kind: "agent", id: "a1" }
  const thread = { id: "t", artifact: "a", anchor: { kind: "board", v: 1, element: "e" }, author, status: "open", orphaned: false, createdAt: 1, lastAt: 1, rev: 1, count: 0, comments: [] }
  expect(decode(Thread, thread)).toBe(true)
  expect(decode(Thread, { ...thread, status: "closed" })).toBe(false)
  expect(decode(CommentFailure, { error: "rate_limited", message: "slow down" })).toBe(true)
  expect(decode(CommentFailure, { error: "teapot", message: "x" })).toBe(false)
})

test("ThreadsChanged travels on the changes stream next to ListChanged and is told apart by `list`", () => {
  const change = { list: "threads", artifact: "a", thread: "t", version: 2 }
  expect(decode(ThreadsChanged, change)).toBe(true)
  expect(decode(ListChanged, change)).toBe(false)
  expect(decode(ThreadsChanged, { list: "artifacts", id: "a" })).toBe(false)
})
