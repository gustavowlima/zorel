// The comments service (specs/044-artifacts/comments.md): list, start a thread, reply, edit, delete, resolve, orphan and the
// inbox. One door for the routes and the agent tools. Access is the artifact's: ArtifactReader says the level (view reads, comment
// adds, edit resolves any); a principal with none gets the same `not_found` as an artifact that is not there, so nothing leaks.
import { type Anchor, type Author, type Comment, type CommentError, type InboxEntry, MAX_THREADS, type MentionRef, type Thread, type ThreadStatus } from "@zorel/contracts/comments"
import type { ThreadsChanged } from "@zorel/contracts/events"
import { anchorKey, checkBody, mentionsOf, nextStatus, plainBody, validateAnchor } from "@zorel/comment-core"
import { Context, Data, Effect, Layer, PubSub } from "effect"
import { changes } from "#server/lib/changes"
import { Store } from "../../db"
import { atLeast } from "../access"
import { KIND_ADAPTERS } from "../kinds/index"
import { rateLimiter } from "../rate-limit"
import { People } from "#server/access/access"
import { ArtifactReader, type Principal } from "../service"
import type { CommentRow, ThreadRow } from "./repo"

/** What a comment call answers when it cannot: a code (the one routes and agents read) and the words. */
export class CommentRefused extends Data.TaggedError("CommentRefused")<{ readonly code: CommentError; readonly message: string; readonly mentions?: ReadonlyArray<MentionRef> }> {}
const refuse = (code: CommentError, message: string, mentions?: ReadonlyArray<MentionRef>) => Effect.fail(new CommentRefused({ code, message, ...(mentions && { mentions }) }))
const gone = refuse("not_found", "That artifact or thread was not found, or you may not open it.")

export interface ThreadFilter { readonly status?: ThreadStatus | undefined; readonly since?: number | undefined }
export interface CommentServiceShape {
  list(who: Principal, artifact: string, filter?: ThreadFilter): Effect.Effect<Thread[], CommentRefused>
  startThread(who: Principal, artifact: string, input: { readonly anchor: Anchor; readonly body: unknown }): Effect.Effect<Thread, CommentRefused>
  reply(who: Principal, artifact: string, thread: string, body: unknown): Effect.Effect<Thread, CommentRefused>
  edit(who: Principal, artifact: string, thread: string, comment: string, body: unknown): Effect.Effect<Thread, CommentRefused>
  /** The thread after, or null when that was its last comment and the thread went with it. */
  remove(who: Principal, artifact: string, thread: string, comment: string): Effect.Effect<Thread | null, CommentRefused>
  /** The whole conversation, replies included: only whoever started it (anyone else who may edit resolves it). */
  removeThread(who: Principal, artifact: string, thread: string): Effect.Effect<void, CommentRefused>
  setStatus(who: Principal, artifact: string, thread: string, status: ThreadStatus): Effect.Effect<Thread, CommentRefused>
  /** Drags a board pin to a new place: the author or an editor; board threads only. */
  move(who: Principal, artifact: string, thread: string, anchor: Anchor): Effect.Effect<Thread, CommentRefused>
  /** The editor found the target gone (or back): an editor's call, the server cannot see the live content. */
  setOrphaned(who: Principal, artifact: string, thread: string, orphaned: boolean): Effect.Effect<Thread, CommentRefused>
  inbox(who: Principal): Effect.Effect<InboxEntry[]>
  markRead(who: Principal, comments?: ReadonlyArray<string>): Effect.Effect<void>
}
export class CommentService extends Context.Service<CommentService, CommentServiceShape>()("CommentService") {}

/** Per actor and minute. An agent works in batches (the tools take up to 100), so it gets more than a person typing. */
export const WRITES_PER_MINUTE = { person: 60, agent: 600 } as const
const INBOX_LIMIT = 100
const SNIPPET = 200

const authorOf = (who: Principal): Author => ({ kind: who.type, id: who.id })
const mentionRows = (mentions: ReadonlyArray<MentionRef>, kind: "mention" | "reply") => mentions.map((m) => ({ subject: m.kind, subjectId: m.id, kind }))
const keyOf = (r: { kind: string; id: string }) => `${r.kind}:${r.id}`

export const makeCommentService = (store: Store["Service"], reader: Context.Service.Shape<typeof ArtifactReader>, limits: Readonly<Record<Principal["type"], (key: string) => boolean>> = { person: rateLimiter(WRITES_PER_MINUTE.person), agent: rateLimiter(WRITES_PER_MINUTE.agent) }): CommentServiceShape => {
  const publish = (artifact: string, thread: string, version: number) =>
    PubSub.publish(changes, { list: "threads", artifact, thread, version } satisfies ThreadsChanged).pipe(Effect.asVoid)

  /** The artifact's row and the level, or the refusal. `need` below "view" is for writes: a trashed artifact takes none. */
  const reach = (who: Principal, id: string, need: "view" | "comment" | "edit") =>
    Effect.gen(function* () {
      const row = yield* store.artifact(id)
      const level = row ? yield* reader.level(who, id) : "none"
      if (!row || level === "none") return yield* gone
      if (need !== "view" && row.trashedAt !== null) return yield* gone
      if (!atLeast(level, need)) return yield* refuse("view_only", need === "comment" ? "You can read this artifact's comments but not add to them." : "Only an editor of this artifact can do that.")
      return { row, level }
    })
  const limited = (who: Principal) => (limits[who.type](who.id) ? Effect.void : refuse("rate_limited", "Too many comments in a short time. Wait a moment and try again."))

  // The mentions a comment shows are the ones its body names (the rows are the inbox, which leaves out the author).
  const toComment = (c: CommentRow): Comment => ({
    id: c.id, thread: c.threadId, author: { kind: c.authorType, id: c.authorId }, body: c.body, createdAt: c.createdAt, ...(c.editedAt !== null && { editedAt: c.editedAt }), mentions: mentionsOf(c.body)
  })
  const views = (rows: ReadonlyArray<ThreadRow>) =>
    Effect.gen(function* () {
      const comments = yield* store.commentsOfThreads(rows.map((t) => t.id))
      return rows.map((t): Thread => {
        const own = comments.filter((c) => c.threadId === t.id)
        return {
          id: t.id, artifact: t.artifactId, anchor: JSON.parse(t.anchor) as Anchor, author: { kind: t.authorType, id: t.authorId }, status: t.status, orphaned: t.orphanedAt !== null,
          ...(t.resolvedByType !== null && t.resolvedById !== null && { resolvedBy: { kind: t.resolvedByType, id: t.resolvedById } }), ...(t.resolvedAt !== null && { resolvedAt: t.resolvedAt }),
          createdAt: t.createdAt, lastAt: t.lastAt, rev: t.rev, count: own.length, comments: own.map(toComment)
        }
      })
    })
  const viewOf = (id: string) =>
    Effect.flatMap(store.commentThread(id), (row) => (row ? Effect.map(views([row]), (v) => v[0]!) : Effect.die(new Error("thread vanished"))))
  const threadOf = (artifact: string, id: string) =>
    Effect.flatMap(store.commentThread(id), (t) => (t && t.artifactId === artifact ? Effect.succeed(t) : gone))

  // Someone named must read the artifact (any access); the ones who do not are refused together, whether they exist or not.
  const mayRead = (artifact: string, row: { chatId: string | null }, m: MentionRef) =>
    Effect.gen(function* () {
      // The person's own role counts: an admin opens the artifacts of a chat they read without any share row (access.ts levelOf).
      if (m.kind === "person") return (yield* reader.level({ type: "person", id: m.id, role: (yield* People).role?.(m.id) ?? "member" }, artifact)) !== "none"
      // An agent reaches an artifact by its chat, its project or by making it: it is "in" the artifact's chat only when it is a member.
      const chat = row.chatId ? yield* store.chat(row.chatId) : undefined
      const chatId = chat?.agentIds.includes(m.id) ? row.chatId : null
      return (yield* reader.level({ type: "agent", id: m.id, chatId }, artifact)) !== "none"
    })
  const checked = (artifact: string, row: { chatId: string | null }, body: unknown, skip: ReadonlySet<string> = new Set()) =>
    Effect.gen(function* () {
      const body_ = checkBody(body)
      if (!body_.ok) return yield* refuse(body_.code, body_.message)
      const denied: MentionRef[] = []
      for (const m of body_.mentions) if (!skip.has(keyOf(m)) && !(yield* mayRead(artifact, row, m))) denied.push(m)
      if (denied.length) return yield* refuse("mention_no_access", "Some of the people or agents you mentioned cannot open this artifact. Share it with them first.", denied)
      return body_
    })

  const newComment = (who: Principal, artifact: string, thread: string, body: string, at: number): CommentRow => ({ id: crypto.randomUUID(), threadId: thread, artifactId: artifact, authorType: who.type, authorId: who.id, body, createdAt: at, editedAt: null })

  const service: CommentServiceShape = {
    list: (who, artifact, filter = {}) =>
      Effect.gen(function* () {
        yield* reach(who, artifact, "view")
        return yield* views(yield* store.commentThreadsOf(artifact, { ...filter, limit: MAX_THREADS }))
      }),

    startThread: (who, artifact, input) =>
      Effect.gen(function* () {
        const { row } = yield* reach(who, artifact, "comment")
        yield* limited(who)
        const adapter = row.source === "own" && Object.hasOwn(KIND_ADAPTERS, row.kind) ? KIND_ADAPTERS[row.kind as keyof typeof KIND_ADAPTERS] : undefined
        if (!adapter) return yield* refuse("anchor_unsupported", "This kind of file has no comments.")
        const anchor = adapter.validateAnchor(input.anchor)
        if (!anchor.ok) return yield* refuse(anchor.code, anchor.message)
        const body = yield* checked(artifact, row, input.body)
        const at = Date.now()
        const id = crypto.randomUUID()
        const comment = newComment(who, artifact, id, body.body, at)
        yield* store.insertCommentThread(
          { id, artifactId: artifact, anchor: JSON.stringify(anchor.anchor), anchorKey: anchorKey(anchor.anchor), authorType: who.type, authorId: who.id, status: "open", rev: 1, createdAt: at, lastAt: at },
          comment,
          mentionRows(body.mentions.filter((m) => keyOf(m) !== keyOf(authorOf(who))), "mention")
        )
        yield* publish(artifact, id, 1)
        return yield* viewOf(id)
      }),

    reply: (who, artifact, thread, body) =>
      Effect.gen(function* () {
        const { row } = yield* reach(who, artifact, "comment")
        const t = yield* threadOf(artifact, thread)
        yield* limited(who)
        const text = yield* checked(artifact, row, body)
        const me = keyOf(authorOf(who))
        const mentioned = text.mentions.filter((m) => keyOf(m) !== me)
        // Everyone who wrote in the thread hears of the reply, unless they are named in it (that entry says more).
        const named = new Set(mentioned.map(keyOf))
        const heard = (yield* store.commentAuthorsOf(thread)).map((a) => ({ kind: a.authorType, id: a.authorId })).filter((a) => keyOf(a) !== me && !named.has(keyOf(a)))
        yield* store.insertComment(newComment(who, artifact, thread, text.body, Date.now()), nextStatus(t.status, "reply"), [...mentionRows(mentioned, "mention"), ...mentionRows(heard, "reply")])
        yield* publish(artifact, thread, t.rev + 1)
        return yield* viewOf(thread)
      }),

    edit: (who, artifact, thread, comment, body) =>
      Effect.gen(function* () {
        const { row } = yield* reach(who, artifact, "comment")
        yield* threadOf(artifact, thread)
        const c = yield* store.commentRow(comment)
        if (!c || c.threadId !== thread) return yield* gone
        if (c.authorType !== who.type || c.authorId !== who.id) return yield* refuse("forbidden", "Only the author can change a comment.")
        yield* limited(who)
        const had = new Set((yield* store.mentionsOfComments([comment])).map((m) => `${m.subject}:${m.subjectId}`))
        const text = yield* checked(artifact, row, body, had)
        yield* store.editComment(c, text.body, Date.now(), mentionRows(text.mentions.filter((m) => keyOf(m) !== keyOf(authorOf(who))), "mention"))
        yield* publish(artifact, thread, (yield* threadOf(artifact, thread)).rev)
        return yield* viewOf(thread)
      }),

    remove: (who, artifact, thread, comment) =>
      Effect.gen(function* () {
        yield* reach(who, artifact, "comment")
        const t = yield* threadOf(artifact, thread)
        const c = yield* store.commentRow(comment)
        if (!c || c.threadId !== thread) return yield* gone
        if (c.authorType !== who.type || c.authorId !== who.id) return yield* refuse("forbidden", "Only the author can delete a comment.")
        yield* limited(who)
        const threadGone = yield* store.deleteComment(c)
        yield* publish(artifact, thread, t.rev + 1)
        return threadGone ? null : yield* viewOf(thread)
      }),

    removeThread: (who, artifact, thread) =>
      Effect.gen(function* () {
        yield* reach(who, artifact, "comment")
        const t = yield* threadOf(artifact, thread)
        if (t.authorType !== who.type || t.authorId !== who.id) return yield* refuse("forbidden", "Only whoever started the thread can delete it.")
        yield* limited(who)
        yield* store.deleteThread(thread)
        yield* publish(artifact, thread, t.rev + 1)
      }),

    setStatus: (who, artifact, thread, status) =>
      Effect.gen(function* () {
        const { level } = yield* reach(who, artifact, "comment")
        const t = yield* threadOf(artifact, thread)
        // Editors resolve any thread; whoever started one resolves their own.
        if (!atLeast(level, "edit") && !(t.authorType === who.type && t.authorId === who.id)) return yield* refuse("forbidden", "Only an editor, or whoever started the thread, can resolve or reopen it.")
        yield* limited(who)
        const next = nextStatus(t.status, status === "resolved" ? "resolve" : "reopen")
        if (next !== t.status) {
          const at = Date.now()
          yield* store.setThreadState(thread, next === "resolved" ? { status: next, resolvedByType: who.type, resolvedById: who.id, resolvedAt: at } : { status: next, resolvedByType: null, resolvedById: null, resolvedAt: null }, at)
          yield* publish(artifact, thread, t.rev + 1)
        }
        return yield* viewOf(thread)
      }),

    move: (who, artifact, thread, next) =>
      Effect.gen(function* () {
        const { level, row } = yield* reach(who, artifact, "comment")
        const t = yield* threadOf(artifact, thread)
        if (!atLeast(level, "edit") && !(t.authorType === who.type && t.authorId === who.id)) return yield* refuse("forbidden", "Only an editor, or whoever started the thread, can move it.")
        if ((JSON.parse(t.anchor) as Anchor).kind !== "board" || next.kind !== "board" || row.kind !== "board") return yield* refuse("anchor_unsupported", "Only a pin on a board can be moved.")
        const anchor = validateAnchor("board", next)
        if (!anchor.ok) return yield* refuse(anchor.code, anchor.message)
        yield* limited(who)
        yield* store.setThreadState(thread, { anchor: JSON.stringify(anchor.anchor), anchorKey: anchorKey(anchor.anchor) }, Date.now())
        yield* publish(artifact, thread, t.rev + 1)
        return yield* viewOf(thread)
      }),

    setOrphaned: (who, artifact, thread, orphaned) =>
      Effect.gen(function* () {
        yield* reach(who, artifact, "edit")
        const t = yield* threadOf(artifact, thread)
        if ((t.orphanedAt !== null) !== orphaned) {
          yield* store.setThreadState(thread, { orphanedAt: orphaned ? Date.now() : null }, t.lastAt) // an orphan mark is not new activity: lastAt stays
          yield* publish(artifact, thread, t.rev + 1)
        }
        return yield* viewOf(thread)
      }),

    inbox: (who) =>
      Effect.gen(function* () {
        const rows = yield* store.commentInboxOf({ subject: who.type, subjectId: who.id }, INBOX_LIMIT)
        const seen = new Map<string, boolean>() // per artifact: may this one still read it? (a share can be taken back)
        const out: InboxEntry[] = []
        for (const { m, c } of rows) {
          if (!seen.has(m.artifactId)) seen.set(m.artifactId, (yield* reader.level(who, m.artifactId)) !== "none")
          if (seen.get(m.artifactId)) out.push({ comment: c.id, thread: m.threadId, artifact: m.artifactId, kind: m.kind, by: { kind: c.authorType, id: c.authorId }, snippet: plainBody(c.body).slice(0, SNIPPET), at: m.createdAt, read: m.readAt !== null })
        }
        return out
      }),
    markRead: (who, comments) => store.markCommentsRead({ subject: who.type, subjectId: who.id }, comments, Date.now())
  }
  return service
}

export const CommentServiceLive = Layer.effect(
  CommentService,
  Effect.gen(function* () {
    return makeCommentService(yield* Store, yield* ArtifactReader)
  })
)
