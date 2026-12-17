// The life of a thread (comments.md sections 2 and 6): open or resolved; a reply after a resolve reopens it; an edited anchor
// target leaves a resolved thread resolved; a target that is gone makes the thread orphaned, never re-anchored.
import type { Comment, Thread, ThreadStatus } from "@zorel/contracts/comments"

export type ThreadEvent = "reply" | "resolve" | "reopen"
/** The status after an event: a dictionary, so the machine reads as a table. Resolving a resolved thread, or reopening an open one, changes nothing. */
const NEXT: Readonly<Record<ThreadEvent, Readonly<Record<ThreadStatus, ThreadStatus>>>> = {
  reply: { open: "open", resolved: "open" },
  resolve: { open: "resolved", resolved: "resolved" },
  reopen: { open: "open", resolved: "open" }
}
export const nextStatus = (status: ThreadStatus, event: ThreadEvent): ThreadStatus => NEXT[event][status]

/** Anchors that no longer point at anything: `exists` answers per thread (undefined = cannot tell, so the thread keeps its state). */
export const markOrphans = <T extends Pick<Thread, "anchor" | "orphaned">>(threads: ReadonlyArray<T>, exists: (anchor: T["anchor"]) => boolean | undefined): T[] =>
  threads.map((t) => {
    const found = exists(t.anchor)
    return found === undefined || found === !t.orphaned ? t : { ...t, orphaned: !found }
  })

/** The text and the position to draw order by: the document's own order is the caller's (a range has none without the live document). */
export const byTime = (a: Pick<Thread, "lastAt" | "id">, b: Pick<Thread, "lastAt" | "id">) => b.lastAt - a.lastAt || (a.id < b.id ? -1 : 1)
export const byCreated = (a: Pick<Thread, "createdAt" | "id">, b: Pick<Thread, "createdAt" | "id">) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)
export const byCommentTime = (a: Pick<Comment, "createdAt" | "id">, b: Pick<Comment, "createdAt" | "id">) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)

export type ThreadOrder = "recent" | "created" | "position"
/** Open threads first, then by the order asked. "position" takes the caller's rank of an anchor (the editor knows where a range sits); threads without a rank go last. */
export const orderThreads = <T extends Pick<Thread, "status" | "lastAt" | "createdAt" | "id" | "anchor">>(threads: ReadonlyArray<T>, order: ThreadOrder = "recent", rankOf: (anchor: T["anchor"]) => number | undefined = () => undefined): T[] => {
  const within = order === "created" ? byCreated : byTime
  const position = (t: T) => rankOf(t.anchor) ?? Number.POSITIVE_INFINITY
  return [...threads].sort((a, b) => {
    if (a.status !== b.status) return a.status === "open" ? -1 : 1
    if (order === "position") return position(a) - position(b) || byCreated(a, b)
    return within(a, b)
  })
}

export interface ThreadFilter { readonly status?: ThreadStatus | undefined; readonly mine?: { readonly kind: "person" | "agent"; readonly id: string } | undefined; readonly anchorKey?: string | undefined }
/** `mine`: threads the person started or took part in. */
export const filterThreads = <T extends Pick<Thread, "status" | "author" | "comments">>(threads: ReadonlyArray<T>, f: ThreadFilter, keyOf?: (t: T) => string): T[] =>
  threads.filter((t) => {
    if (f.status && t.status !== f.status) return false
    if (f.mine && !(sameAuthor(t.author, f.mine) || t.comments.some((c) => sameAuthor(c.author, f.mine!)))) return false
    return f.anchorKey === undefined || keyOf?.(t) === f.anchorKey
  })

const sameAuthor = (a: { kind: string; id: string }, b: { kind: string; id: string }) => a.kind === b.kind && a.id === b.id
