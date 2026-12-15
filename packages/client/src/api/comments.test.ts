import { expect, test } from "bun:test"
import { createEngine, EngineError, type Transport } from "../index.ts"
import { commentError } from "./comments.ts"

const anchor = { kind: "board", v: 1, element: "e1" }
const author = { kind: "person", id: "u1" }
const thread = { id: "t1", artifact: "a 1", anchor, author, status: "open", orphaned: false, createdAt: 1, lastAt: 2, rev: 1, count: 1, comments: [{ id: "c1", thread: "t1", author, body: "hi", createdAt: 1, mentions: [] }] }

const make = (answer: (method: string, path: string, body?: unknown) => unknown) => {
  const sent: Array<{ method: string; path: string; body?: unknown }> = []
  const transport: Transport = { request: async (method, path, body) => (sent.push({ method, path, body }), answer(method, path, body)), rpc: async () => [], stream: () => () => {} }
  return { sent, engine: createEngine(transport) }
}

test("list encodes the artifact and the filters and decodes the threads with the contract", async () => {
  const { engine, sent } = make(() => ({ threads: [thread] }))
  const out = await engine.comments.list("a 1", { status: "open", since: 5 })
  expect(out[0]?.comments[0]?.body).toBe("hi")
  expect(sent[0]).toMatchObject({ method: "GET", path: "/api/artifacts/a%201/threads?status=open&since=5" })
  await engine.comments.list("a 1")
  expect(sent[1]?.path).toBe("/api/artifacts/a%201/threads")
})

test("start, reply, edit, resolve, reopen, orphan and remove call their routes", async () => {
  const { engine, sent } = make(() => thread)
  await engine.comments.start("a1", { anchor: anchor as never, body: "x" })
  await engine.comments.reply("a1", "t1", "y")
  await engine.comments.edit("a1", "t1", "c1", "z")
  await engine.comments.resolve("a1", "t1")
  await engine.comments.reopen("a1", "t1")
  await engine.comments.setOrphaned("a1", "t1", true)
  await engine.comments.remove("a1", "t1", "c1")
  expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual([
    "POST /api/artifacts/a1/threads",
    "POST /api/artifacts/a1/threads/t1/comments",
    "PATCH /api/artifacts/a1/threads/t1/comments/c1",
    "POST /api/artifacts/a1/threads/t1/resolve",
    "POST /api/artifacts/a1/threads/t1/reopen",
    "PUT /api/artifacts/a1/threads/t1/orphan",
    "DELETE /api/artifacts/a1/threads/t1/comments/c1"
  ])
  expect(sent[0]?.body).toEqual({ anchor, body: "x" })
})

test("an answer that breaks the contract is refused; the inbox decodes", async () => {
  const bad = make(() => ({ threads: [{ ...thread, status: "weird" }] }))
  await expect(bad.engine.comments.list("a1")).rejects.toBeDefined()
  const { engine, sent } = make(() => ({ entries: [{ comment: "c1", thread: "t1", artifact: "a1", kind: "mention", by: author, snippet: "hi", at: 1, read: false }] }))
  expect((await engine.comments.inbox())[0]?.kind).toBe("mention")
  await engine.comments.markRead(["c1"])
  expect(sent[1]).toMatchObject({ method: "POST", path: "/api/comments/inbox/read", body: { comments: ["c1"] } })
})

test("commentError reads the code of a refusal and the mentions that cannot open the artifact", () => {
  const refused = new EngineError("x", { error: "mention_no_access", message: "share first", mentions: [{ kind: "person", id: "u2" }] })
  expect(commentError(refused)).toEqual({ code: "mention_no_access", message: "share first", mentions: [{ kind: "person", id: "u2" }] })
  expect(commentError(new EngineError("x", { error: "nope" }))).toBeUndefined()
  expect(commentError(new Error("net"))).toBeUndefined()
})

test("ThreadsChanged is its own item on the changes stream and the list stream ignores it", () => {
  const seen: unknown[] = []
  const lists: unknown[] = []
  let push!: (raw: unknown) => void
  const transport: Transport = { request: async () => ({}), rpc: async () => [], stream: (_t, _p, on) => {
      push = on
      return () => {}
    }
  }
  const engine = createEngine(transport)
  engine.threadChanges((c) => seen.push(c))
  push({ list: "threads", artifact: "a1", thread: "t1", version: 3 })
  push({ list: "artifacts", id: "a1" })
  expect(seen).toEqual([{ list: "threads", artifact: "a1", thread: "t1", version: 3 }])
  engine.changes((c) => lists.push(c))
  push({ list: "threads", artifact: "a1", thread: "t1", version: 3 })
  push({ list: "artifacts", id: "a1" })
  expect(lists).toEqual([{ list: "artifacts", id: "a1" }])
})
