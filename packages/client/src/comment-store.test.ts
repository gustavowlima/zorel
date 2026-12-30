import { expect, test } from "bun:test"
import type { Anchor, Author, Thread } from "@zorel/contracts/comments"
import type { ThreadsChanged } from "@zorel/contracts/events"
import { createCommentStore, type CommentApi } from "./comment-store"

const me: Author = { kind: "person", id: "ana" }
const anchor: Anchor = { kind: "board", v: 1, element: "e1" }
let clock = 0
const thread = (id: string, over: Partial<Thread> = {}): Thread => ({ id, artifact: "a1", anchor, author: me, status: "open", orphaned: false, createdAt: ++clock, lastAt: clock, rev: 1, count: 1, comments: [{ id: `${id}-c1`, thread: id, author: me, body: "hi", createdAt: clock, mentions: [] }], ...over })

const make = (initial: Thread[] = []) => {
  const calls = { list: 0 }
  const state = { threads: initial, fail: false, gate: undefined as Promise<void> | undefined }
  const api: CommentApi = {
    list: async () => (calls.list++, state.fail ? Promise.reject(new Error("offline")) : state.threads),
    start: async (_a, input) => {
      await state.gate
      if (state.fail) throw new Error("refused")
      const t = thread("t-new", { anchor: input.anchor, rev: 1 })
      state.threads = [t, ...state.threads]
      return t
    },
    reply: async (_a, id, body) => {
      await state.gate
      if (state.fail) throw new Error("refused")
      const t = state.threads.find((x) => x.id === id)!
      const next = { ...t, status: "open" as const, rev: t.rev + 1, count: t.count + 1, comments: [...t.comments, { id: "c-real", thread: id, author: me, body, createdAt: 9, mentions: [] }] }
      state.threads = state.threads.map((x) => (x.id === id ? next : x))
      return next
    },
    resolve: async (_a, id) => {
      await state.gate
      if (state.fail) throw new Error("refused")
      const next = { ...state.threads.find((x) => x.id === id)!, status: "resolved" as const, rev: 5 }
      state.threads = state.threads.map((x) => (x.id === id ? next : x))
      return next
    },
    move: async (_a, id, to) => {
      await state.gate
      if (state.fail) throw new Error("refused")
      const next = { ...state.threads.find((x) => x.id === id)!, anchor: to, rev: 7 }
      state.threads = state.threads.map((x) => (x.id === id ? next : x))
      return next
    },
    reopen: async () => thread("x"),
    edit: async () => thread("x"),
    remove: async () => {},
    removeThread: async (_a, id) => {
      state.threads = state.threads.filter((x) => x.id !== id)
    }
  }
  let push: ((c: ThreadsChanged) => void) | undefined
  let stops = 0
  const store = createCommentStore(api, (on) => {
      push = on
      return () => {
        stops++
        push = undefined
      }
    }, { coalesceMs: 5, retryMs: 20 })
  return { store, state, calls, emit: (c: ThreadsChanged) => push?.(c), stops: () => stops, subscribed: () => push !== undefined }
}
const tick = (ms = 25) => Bun.sleep(ms)

test("opens with a read, exposes open first and the status filter as a view over one list", async () => {
  const { store, calls } = make([thread("a", { status: "resolved" }), thread("b")])
  const h = store.open("a1")
  expect(h.getSnapshot().state).toBe("loading")
  const off = h.subscribe(() => {})
  await tick()
  const s = h.getSnapshot()
  expect([s.state, s.all.length, s.counts]).toEqual(["ready", 2, { open: 1, resolved: 1 }])
  expect(s.threads.map((t) => t.id)).toEqual(["b"]) // the default filter is open
  h.setFilter("all")
  expect(h.getSnapshot().threads.map((t) => t.id)).toEqual(["b", "a"])
  h.setFilter("resolved")
  expect(h.getSnapshot().threads.map((t) => t.id)).toEqual(["a"])
  expect(calls.list).toBe(1) // switching the filter never reads again
  off()
})

test("a push refetches once for a burst; our own change does not refetch; the last unsubscribe stops the push", async () => {
  const { store, state, calls, emit, stops, subscribed } = make([thread("a")])
  const h = store.open("a1")
  const off = h.subscribe(() => {})
  await tick()
  expect(subscribed()).toBe(true)
  state.threads = [thread("a", { rev: 2 }), thread("z")]
  for (const v of [2, 2, 3]) emit({ list: "threads", artifact: "a1", thread: "z", version: v })
  emit({ list: "threads", artifact: "other", thread: "q", version: 1 })
  await tick()
  expect(calls.list).toBe(2)
  expect(h.getSnapshot().all).toHaveLength(2)
  // what we already hold at that version is not read again
  emit({ list: "threads", artifact: "a1", thread: "z", version: 1 })
  await tick()
  expect(calls.list).toBe(2)
  off()
  expect(stops()).toBe(1)
  expect(subscribed()).toBe(false)
})

test("add shows the thread at once and keeps the engine's version; a refusal takes it back and rejects", async () => {
  const { store, state } = make([])
  const h = store.open("a1")
  const off = h.subscribe(() => {})
  await tick()
  let release!: () => void
  state.gate = new Promise((r) => (release = r))
  const pending = h.add(anchor, "first", me)
  expect(h.getSnapshot().all.map((t) => [t.id.startsWith("pending-"), t.comments[0]!.body])).toEqual([[true, "first"]])
  expect(h.getSnapshot().pending.size).toBe(1)
  release()
  await pending
  expect(h.getSnapshot().all.map((t) => t.id)).toEqual(["t-new"])
  expect(h.getSnapshot().pending.size).toBe(0)
  state.fail = true
  const refused = h.add(anchor, "second", me)
  expect(h.getSnapshot().all).toHaveLength(2)
  await expect(refused).rejects.toThrow("refused")
  expect(h.getSnapshot().all.map((t) => t.id)).toEqual(["t-new"])
  off()
})

test("reply and resolve are optimistic and roll back; a reply to a resolved thread reopens it on screen", async () => {
  const { store, state } = make([thread("a", { status: "resolved" })])
  const h = store.open("a1")
  const off = h.subscribe(() => {})
  await tick()
  h.setFilter("all")
  let release!: () => void
  state.gate = new Promise((r) => (release = r))
  const sent = h.reply("a", "more", me)
  let t = h.getSnapshot().all[0]!
  expect([t.status, t.count, t.comments.at(-1)!.body]).toEqual(["open", 2, "more"])
  release()
  await sent
  t = h.getSnapshot().all[0]!
  expect([t.status, t.comments.at(-1)!.id]).toEqual(["open", "c-real"])
  state.gate = undefined
  state.fail = true
  await expect(h.resolve("a")).rejects.toThrow()
  expect(h.getSnapshot().all[0]!.status).toBe("open") // the flip was taken back
  state.fail = false
  await h.resolve("a")
  expect(h.getSnapshot().all[0]!.status).toBe("resolved")
  off()
})

test("a failed read keeps what was shown, says so, and asks again by itself", async () => {
  const { store, state, calls } = make([thread("a")])
  const h = store.open("a1")
  const off = h.subscribe(() => {})
  await tick()
  state.fail = true
  await h.refresh()
  expect(h.getSnapshot()).toMatchObject({ state: "ready", error: "offline" })
  expect(h.getSnapshot().all).toHaveLength(1)
  state.fail = false
  await tick(60)
  expect(calls.list).toBeGreaterThanOrEqual(3)
  expect(h.getSnapshot().error).toBeUndefined()
  off()
})

test("a first read that fails is `failed`", async () => {
  const { store, state } = make([])
  state.fail = true
  const h = store.open("a1")
  const off = h.subscribe(() => {})
  await tick(10)
  expect(h.getSnapshot().state).toBe("failed")
  off()
})

test("an answer settles the thread with the engine's version", async () => {
  const { store } = make([thread("a", { rev: 5 })])
  const h = store.open("a1")
  const off = h.subscribe(() => {})
  await tick()
  const next = await h.reply("a", "x", me)
  expect([next.rev, h.getSnapshot().all[0]!.rev]).toEqual([6, 6])
  off()
})

test("move shows the pin at the new place at once, keeps the engine's version, and rolls back on a refusal", async () => {
  const { store, state } = make([thread("a")])
  const h = store.open("a1")
  const off = h.subscribe(() => {})
  await tick()
  const to: Anchor = { kind: "board", v: 1, point: { x: 5, y: 6 } }
  let release!: () => void
  state.gate = new Promise((r) => (release = r))
  const sent = h.move("a", to)
  expect(h.getSnapshot().all[0]!.anchor).toEqual(to)
  release()
  await sent
  expect(h.getSnapshot().all[0]!).toMatchObject({ anchor: to, rev: 7 })
  state.gate = undefined
  state.fail = true
  await expect(h.move("a", { kind: "board", v: 1, element: "z" })).rejects.toThrow()
  expect(h.getSnapshot().all[0]!.anchor).toEqual(to) // taken back to the last one
  off()
})

test("a deleted thread leaves the list at once", async () => {
  const { store } = make([thread("a"), thread("b")])
  const h = store.open("a1")
  const off = h.subscribe(() => {})
  await tick()
  await h.removeThread("a")
  expect(h.getSnapshot().all.map((t) => t.id)).toEqual(["b"])
  off()
})
