// What the comments panel shows: one store, one entry per artifact on screen. The threads are read once, then again when the
// engine says one changed (`ThreadsChanged`, one shared subscription; answers coalesced, so a burst is one read). A comment the
// person adds appears at once (optimistic) and is taken back if the engine refuses it. The status filter is a view over the one
// list, so switching it never reads again. Without the push (a read failed: the engine or its socket is away) it asks again every
// `retryMs`, and only then.
import type { Anchor, Author, Comment, Thread, ThreadStatus } from "@zorel/contracts/comments"
import type { ThreadsChanged } from "@zorel/contracts/events"
import { orderThreads, type ThreadOrder } from "@zorel/comment-core"

export type CommentFilter = ThreadStatus | "all"
export interface CommentSnapshot {
  readonly state: "loading" | "ready" | "failed"
  /** The threads the filter keeps, open first, in the order asked. */
  readonly threads: ReadonlyArray<Thread>
  /** Every thread, whatever the filter (the markers and the count badge read this). */
  readonly all: ReadonlyArray<Thread>
  readonly filter: CommentFilter
  readonly order: ThreadOrder
  readonly counts: { readonly open: number; readonly resolved: number }
  /** Ids of threads and comments that exist only here until the engine answers. */
  readonly pending: ReadonlySet<string>
  readonly error?: string
}

/** What the store needs of the engine: `engine.comments` and `engine.threadChanges`. */
export interface CommentApi {
  list(artifact: string): Promise<ReadonlyArray<Thread>>
  start(artifact: string, input: { anchor: Anchor; body: string }): Promise<Thread>
  reply(artifact: string, thread: string, body: string): Promise<Thread>
  resolve(artifact: string, thread: string): Promise<Thread>
  reopen(artifact: string, thread: string): Promise<Thread>
  move(artifact: string, thread: string, anchor: Anchor): Promise<Thread>
  edit(artifact: string, thread: string, comment: string, body: string): Promise<Thread>
  remove(artifact: string, thread: string, comment: string): Promise<void>
  removeThread(artifact: string, thread: string): Promise<void>
}
export type PushThreads = (onChanged: (change: ThreadsChanged) => void) => () => void
export interface CommentStoreOptions { readonly coalesceMs?: number; readonly retryMs?: number }

const LOADING: CommentSnapshot = { state: "loading", threads: [], all: [], filter: "open", order: "recent", counts: { open: 0, resolved: 0 }, pending: new Set() }
export const COALESCE_MS = 100
export const RETRY_MS = 30_000

type Overlay = { readonly id: string; readonly apply: (threads: Thread[]) => Thread[] }
interface Entry {
  server: Thread[]
  loaded: boolean
  failed: string | undefined
  filter: CommentFilter
  order: ThreadOrder
  overlays: Overlay[]
  listeners: Set<() => void>
  snapshot: CommentSnapshot
  fetching: boolean
  again: boolean
  timer: ReturnType<typeof setTimeout> | undefined
  retry: ReturnType<typeof setTimeout> | undefined
}

const upsert = (list: Thread[], thread: Thread): Thread[] => {
  const at = list.findIndex((t) => t.id === thread.id)
  if (at === -1) return [thread, ...list]
  return list[at]!.rev > thread.rev ? list : list.map((t, i) => (i === at ? thread : t)) // an older answer never replaces a newer one
}

export function createCommentStore(api: CommentApi, push?: PushThreads, options: CommentStoreOptions = {}) {
  const coalesceMs = options.coalesceMs ?? COALESCE_MS
  const retryMs = options.retryMs ?? RETRY_MS
  const entries = new Map<string, Entry>()
  let stopPush: (() => void) | undefined
  let tmp = 0

  const derive = (e: Entry): CommentSnapshot => {
    const all = orderThreads(e.overlays.reduce((threads, o) => o.apply(threads), e.server), e.order)
    const kept = e.filter === "all" ? all : all.filter((t) => t.status === e.filter)
    const open = all.filter((t) => t.status === "open").length
    return {
      state: e.loaded ? "ready" : e.failed !== undefined ? "failed" : "loading", threads: kept, all, filter: e.filter, order: e.order, counts: { open, resolved: all.length - open },
      pending: new Set(e.overlays.map((o) => o.id)), ...(e.failed !== undefined && { error: e.failed })
    }
  }
  const publish = (e: Entry) => {
    e.snapshot = derive(e)
    for (const notify of e.listeners) notify()
  }

  const fetchNow = async (artifact: string) => {
    const e = entries.get(artifact)
    if (!e) return
    if (e.fetching) {
      e.again = true
      return
    }
    e.fetching = true
    try {
      const threads = await api.list(artifact)
      e.server = [...threads]
      e.loaded = true
      e.failed = undefined
    } catch (error) {
      e.failed = error instanceof Error ? error.message : String(error)
      if (e.retry === undefined && e.listeners.size) e.retry = setTimeout(() => {
        e.retry = undefined
        void fetchNow(artifact)
      }, retryMs)
    } finally {
      e.fetching = false
    }
    publish(e)
    if (e.again) {
      e.again = false
      void fetchNow(artifact)
    }
  }
  const schedule = (artifact: string) => {
    const e = entries.get(artifact)
    if (!e || e.timer !== undefined) return
    e.timer = setTimeout(() => {
      e.timer = undefined
      void fetchNow(artifact)
    }, coalesceMs)
  }

  const changed = (c: ThreadsChanged) => {
    const e = entries.get(c.artifact)
    if (!e) return
    // Our own call already put this version in the list: nothing to read.
    if (e.server.some((t) => t.id === c.thread && t.rev >= c.version)) return
    schedule(c.artifact)
  }

  const start = (artifact: string) => {
    const entry: Entry = { server: [], loaded: false, failed: undefined, filter: "open", order: "recent", overlays: [], listeners: new Set(), snapshot: undefined as never, fetching: false, again: false, timer: undefined, retry: undefined }
    entry.snapshot = derive(entry)
    entries.set(artifact, entry)
    void fetchNow(artifact)
    return entry
  }

  /** An optimistic change: shown now, settled by the engine's answer (kept: `accept` its thread) or taken back (`rollback`). */
  const optimistic = async (e: Entry, overlay: Overlay, call: () => Promise<Thread>): Promise<Thread> => {
    e.overlays.push(overlay)
    publish(e)
    try {
      const thread = await call()
      e.server = upsert(e.server, thread)
      return thread
    } finally {
      e.overlays = e.overlays.filter((o) => o !== overlay) // on a refusal the overlay goes and nothing was kept: the rollback
      publish(e)
    }
  }
  const comment = (author: Author, body: string, thread: string, id: string): Comment => ({ id, thread, author, body, createdAt: Date.now(), mentions: [] })

  return {
    /** The handle of one artifact's comments. Each `subscribe` is counted; the last `unsubscribe` lets the entry and the shared subscription go. */
    open(artifact: string) {
      const entry = () => entries.get(artifact) ?? start(artifact)
      const set = (patch: Partial<Pick<Entry, "filter" | "order">>) => act(artifact, (e) => Object.assign(e, patch))
      return {
        subscribe: (listener: () => void) => {
          const e = entry()
          e.listeners.add(listener)
          stopPush ??= push?.(changed)
          return () => {
            e.listeners.delete(listener)
            if (e.listeners.size) return
            clearTimeout(e.timer)
            clearTimeout(e.retry)
            entries.delete(artifact)
            if (entries.size === 0) {
              stopPush?.()
              stopPush = undefined
            }
          }
        },
        getSnapshot: () => entries.get(artifact)?.snapshot ?? LOADING, // never starts a read: subscribing does
        setFilter: (filter: CommentFilter) => set({ filter }),
        setOrder: (order: ThreadOrder) => set({ order }),
        /** Read again now (the retry button). */
        refresh: () => fetchNow(artifact),
        /** A new thread on an anchor, shown at once as `me`. Rejects (after the rollback) with the engine's refusal: read it with `commentError`. */
        add: (anchor: Anchor, body: string, me: Author) => {
          const id = `pending-${++tmp}`
          const now = Date.now()
          const thread: Thread = { id, artifact, anchor, author: me, status: "open", orphaned: false, createdAt: now, lastAt: now, rev: 0, count: 1, comments: [comment(me, body, id, `${id}-c`)] }
          return optimistic(entry(), { id, apply: (all) => [thread, ...all] }, () => api.start(artifact, { anchor, body }))
        },
        /** A reply shown at once; a reply to a resolved thread reopens it, here and on the engine. */
        reply: (threadId: string, body: string, me: Author) => {
          const id = `pending-${++tmp}`
          const c = comment(me, body, threadId, id)
          return optimistic(entry(), { id, apply: (all) => all.map((t) => (t.id === threadId ? { ...t, status: "open" as const, count: t.count + 1, comments: [...t.comments, c] } : t)) }, () => api.reply(artifact, threadId, body))
        },
        resolve: (threadId: string) => flip(entry(), threadId, "resolved", () => api.resolve(artifact, threadId)),
        reopen: (threadId: string) => flip(entry(), threadId, "open", () => api.reopen(artifact, threadId)),
        /** A pin dragged to a new anchor, shown at once; taken back if the engine refuses. */
        move: (threadId: string, anchor: Anchor) =>
          optimistic(entry(), { id: `move-${threadId}-${++tmp}`, apply: (all) => all.map((t) => (t.id === threadId ? { ...t, anchor } : t)) }, () => api.move(artifact, threadId, anchor)),
        edit: (threadId: string, commentId: string, body: string) => api.edit(artifact, threadId, commentId, body).then((t) => (act(artifact, (e) => (e.server = upsert(e.server, t))), t)),
        removeThread: (threadId: string) => api.removeThread(artifact, threadId).then(() => fetchNow(artifact)),
        remove: (threadId: string, commentId: string) => api.remove(artifact, threadId, commentId).then(() => fetchNow(artifact))
      }
    }
  }

  function act(artifact: string, change: (e: Entry) => void) {
    const e = entries.get(artifact)
    if (!e) return
    change(e)
    publish(e)
  }
  function flip(e: Entry, threadId: string, status: ThreadStatus, call: () => Promise<Thread>) {
    return optimistic(e, { id: `flip-${threadId}-${++tmp}`, apply: (all) => all.map((t) => (t.id === threadId ? { ...t, status } : t)) }, call)
  }
}
export type CommentStore = ReturnType<typeof createCommentStore>
