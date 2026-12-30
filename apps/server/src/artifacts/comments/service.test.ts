// The comments service against a real (in-memory) store and the real ArtifactReader / Writer: the access levels, what a denied
// artifact leaks (nothing), anchors that cannot be invented, mentions, the inbox, the status machine and the rate limit.
import { afterAll, beforeAll, expect, test } from "bun:test"
import type { Anchor } from "@zorel/contracts/comments"
import type { ThreadsChanged } from "@zorel/contracts/events"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Context, Effect, Exit, Layer, PubSub, Scope } from "effect"
import * as Y from "yjs"
import { People } from "#server/access/access"
import { changes } from "#server/lib/changes"
import { Store } from "../../db"
import { buildArtifactService } from "../artifact-service"
import { singleBackend } from "../blob-store/blob-store"
import { diskBlobStore } from "../blob-store/disk"
import type { Principal } from "../service"
import { type CommentRefused, makeCommentService } from "./service"

const root = mkdtempSync(join(tmpdir(), "zorel-comments-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const person = (id: string, role: "member" | "admin" = "member"): Principal => ({ type: "person", id, role })
const ana = person("ana") // owns the artifacts
const caio = person("caio") // commenter
const dia = person("dia") // viewer
const eve = person("eve") // no access
const bia = person("bia", "admin")
const scope = Scope.makeUnsafe()
let w!: { store: typeof Store.Service; svc: ReturnType<typeof buildArtifactService>; comments: ReturnType<typeof makeCommentService>; agent: string }

beforeAll(async () => {
  const store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  const svc = buildArtifactService({ store, blobs: singleBackend(diskBlobStore(join(root, "artifacts"))), dataDir: root, chatRoot: () => Effect.succeed(undefined) })
  const agent = await Effect.runPromise(store.createAgent({ name: "Um", instructions: "x", model: "m" }))
  w = { store, svc, comments: makeCommentService(store, svc.reader), agent: agent.id }
})
afterAll(() => Effect.runPromise(Scope.close(scope, Exit.void)))

const svcRun = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true })))
const run = <A>(e: Effect.Effect<A, CommentRefused>) => Effect.runPromise(e)
const refusal = async <A>(e: Effect.Effect<A, CommentRefused>) => {
  const r = await Effect.runPromise(Effect.flip(e))
  return { code: r.code, message: r.message, mentions: r.mentions }
}
const inboxOf = async (who: Principal, artifact: string) => (await run(w.comments.inbox(who))).filter((e) => e.artifact === artifact)
const code = async <A>(e: Effect.Effect<A, CommentRefused>) => (await refusal(e)).code

const make = async (kind: "document" | "board" | "sheet" = "board") => {
  const meta = await svcRun(w.svc.writer.create(ana, { kind, title: `T ${crypto.randomUUID().slice(0, 4)}` }))
  await svcRun(w.svc.writer.setShare(ana, meta.id, { workspace: "none", agents: "none", rows: [{ subject: "person", id: "caio", level: "comment" }, { subject: "person", id: "dia", level: "view" }] }))
  return meta.id
}
const el = (id = "e1"): Anchor => ({ kind: "board", v: 1, element: id })
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const range = (): Anchor => {
  const text = new Y.Doc().getText("t")
  text.insert(0, "hello world")
  const at = (i: number) => b64(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, i)))
  return { kind: "document", v: 1, range: { start: at(0), end: at(5) }, quote: "hello" }
}

test("a commenter writes, a viewer only reads, nobody else learns the artifact exists", async () => {
  const a = await make()
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "  Why this one?  " }))
  expect(t).toMatchObject({ artifact: a, status: "open", count: 1, orphaned: false, rev: 1, author: { kind: "person", id: "caio" } })
  expect(t.comments[0]).toMatchObject({ body: "Why this one?", author: { kind: "person", id: "caio" } })
  expect((await run(w.comments.list(dia, a))).map((x) => x.id)).toEqual([t.id]) // a viewer reads
  expect(await code(w.comments.startThread(dia, a, { anchor: el(), body: "x" }))).toBe("view_only")
  expect(await code(w.comments.reply(dia, a, t.id, "x"))).toBe("view_only")
  // eve has no access: the same answer as for an artifact that is not there, in every call
  const missing = await refusal(w.comments.list(eve, "no-such-artifact"))
  const denied: ReadonlyArray<Effect.Effect<unknown, CommentRefused>> = [w.comments.list(eve, a), w.comments.startThread(eve, a, { anchor: el(), body: "x" }), w.comments.reply(eve, a, t.id, "x"), w.comments.setStatus(eve, a, t.id, "resolved"), w.comments.remove(eve, a, t.id, t.comments[0]!.id)]
  for (const call of denied) {
    expect(await refusal(call)).toMatchObject({ code: "not_found", message: missing.message })
  }
  expect(await code(w.comments.list(ana, "no-such-artifact"))).toBe("not_found")
  // a thread id of another artifact is not found through this one
  const other = await make()
  expect(await code(w.comments.reply(caio, other, t.id, "x"))).toBe("not_found")
})

test("the owner and an admin comment without a share row; a workspace comment level reaches everyone", async () => {
  const a = await make()
  expect((await run(w.comments.startThread(ana, a, { anchor: el(), body: "mine" }))).author.id).toBe("ana")
  expect((await run(w.comments.list(bia, a))).length).toBe(1) // an admin reaches own artifacts
  await svcRun(w.svc.writer.setShare(ana, a, { workspace: "comment", agents: "none", rows: [] }))
  expect((await run(w.comments.startThread(eve, a, { anchor: el("e2"), body: "now I can" }))).author.id).toBe("eve")
})

test("resolve: an editor resolves any thread, the author their own, someone else cannot; a reply reopens", async () => {
  const a = await make()
  await svcRun(w.svc.writer.setShare(ana, a, { workspace: "none", agents: "none", rows: [{ subject: "person", id: "caio", level: "comment" }, { subject: "person", id: "dia", level: "comment" }] }))
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "one" }))
  expect(await code(w.comments.setStatus(dia, a, t.id, "resolved"))).toBe("forbidden")
  const done = await run(w.comments.setStatus(caio, a, t.id, "resolved"))
  expect(done).toMatchObject({ status: "resolved", resolvedBy: { kind: "person", id: "caio" }, rev: 2 })
  expect(done.resolvedAt).toBeGreaterThan(0)
  expect((await run(w.comments.setStatus(caio, a, t.id, "resolved"))).rev).toBe(2) // idempotent: no change, no new revision
  const reopened = await run(w.comments.reply(dia, a, t.id, "still broken")) // someone else replies in a resolved thread
  expect(reopened).toMatchObject({ status: "open", count: 2 })
  expect(reopened.resolvedBy).toBeUndefined()
  expect((await run(w.comments.setStatus(ana, a, t.id, "resolved"))).status).toBe("resolved") // an editor, not the author
  expect((await run(w.comments.setStatus(ana, a, t.id, "open"))).status).toBe("open")
  expect((await run(w.comments.list(ana, a, { status: "resolved" })))).toEqual([])
  expect((await run(w.comments.list(ana, a, { status: "open" }))).map((x) => x.id)).toEqual([t.id])
})

test("edit and delete are the author's own; the last comment takes the thread", async () => {
  const a = await make()
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "first" }))
  const c1 = t.comments[0]!.id
  expect(await code(w.comments.edit(ana, a, t.id, c1, "hijack"))).toBe("forbidden") // not even the owner
  expect(await code(w.comments.remove(ana, a, t.id, c1))).toBe("forbidden")
  const edited = await run(w.comments.edit(caio, a, t.id, c1, "first, edited"))
  expect(edited.comments[0]).toMatchObject({ body: "first, edited" })
  expect(edited.comments[0]!.editedAt).toBeGreaterThan(0)
  const replied = await run(w.comments.reply(ana, a, t.id, "ok"))
  expect(await run(w.comments.remove(caio, a, t.id, c1))).toMatchObject({ count: 1 })
  expect(await run(w.comments.remove(ana, a, t.id, replied.comments[1]!.id))).toBeNull() // that was the last one
  expect(await run(w.comments.list(ana, a))).toEqual([])
  expect(await code(w.comments.edit(caio, a, t.id, c1, "late"))).toBe("not_found")
})

test("a whole conversation goes with its replies, and only whoever started it may delete it", async () => {
  const a = await make()
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "first" }))
  const kept = await run(w.comments.startThread(ana, a, { anchor: el(), body: "stays" }))
  await run(w.comments.reply(ana, a, t.id, "ok"))
  expect(await code(w.comments.removeThread(ana, a, t.id))).toBe("forbidden") // not even the owner: they resolve it
  await run(w.comments.removeThread(caio, a, t.id))
  expect((await run(w.comments.list(ana, a))).map((x) => x.id)).toEqual([kept.id])
  expect(await code(w.comments.removeThread(caio, a, t.id))).toBe("not_found")
})

test("an anchor cannot be invented: per kind validation, a kind that does not match, kinds without comments yet", async () => {
  const board = await make("board")
  const doc = await make("document")
  const sheet = await make("sheet")
  const bad = (a: unknown) => a as Anchor
  expect(await code(w.comments.startThread(caio, board, { anchor: bad({ kind: "board", v: 1 }), body: "x" }))).toBe("anchor_invalid")
  expect(await code(w.comments.startThread(caio, board, { anchor: bad({ kind: "board", v: 1, element: "<b>" }), body: "x" }))).toBe("anchor_invalid")
  expect(await code(w.comments.startThread(caio, board, { anchor: range(), body: "x" }))).toBe("anchor_invalid") // a document's anchor on a board
  expect(await code(w.comments.startThread(caio, doc, { anchor: bad({ kind: "document", v: 1, range: { start: "AAAA", end: "AAAA" } }), body: "x" }))).toBe("anchor_invalid")
  expect(await code(w.comments.startThread(caio, doc, { anchor: bad({ kind: "document", v: 1 }), body: "x" }))).toBe("anchor_invalid")
  expect(await code(w.comments.startThread(caio, sheet, { anchor: bad({ kind: "sheet", v: 1, tab: "t", row: "r", col: "c", colEnd: "c2" }), body: "x" }))).toBe("anchor_invalid")
  expect((await run(w.comments.startThread(caio, sheet, { anchor: { kind: "sheet", v: 1, tab: "t", row: "r", col: "c" }, body: "x" }))).anchor).toMatchObject({ kind: "sheet", row: "r" })
  expect((await run(w.comments.startThread(caio, doc, { anchor: range(), body: "x" }))).anchor).toMatchObject({ kind: "document", quote: "hello" })
  expect((await run(w.comments.startThread(caio, doc, { anchor: { kind: "document", v: 1, block: "b-1" }, body: "x" }))).anchor).toMatchObject({ block: "b-1" })
  // an element that does not exist (yet) is tolerated: the thread may be orphaned later, never refused here
  expect((await run(w.comments.startThread(caio, board, { anchor: { kind: "board", v: 1, point: { x: 3, y: 4 } }, body: "pin" }))).anchor).toMatchObject({ point: { x: 3, y: 4 } })
  expect((await run(w.comments.list(ana, sheet))).length).toBe(1) // only the valid cell anchor
  // nothing was stored for a refused anchor
  expect((await run(w.comments.list(ana, board))).length).toBe(1)
})

test("a body is plain text up to 4000 characters", async () => {
  const a = await make()
  expect(await code(w.comments.startThread(caio, a, { anchor: el(), body: "   " }))).toBe("body_invalid")
  expect(await code(w.comments.startThread(caio, a, { anchor: el(), body: "x".repeat(4001) }))).toBe("body_invalid")
  expect(await code(w.comments.startThread(caio, a, { anchor: el(), body: 42 }))).toBe("body_invalid")
  expect((await run(w.comments.startThread(caio, a, { anchor: el(), body: "x".repeat(4000) }))).comments[0]!.body.length).toBe(4000)
})

test("a mention of someone without access is refused with the names, and nothing is stored or told", async () => {
  const a = await make()
  const r = await refusal(w.comments.startThread(caio, a, { anchor: el(), body: "ask @[person:eve] and @[person:dia] and @[person:ghost]" }))
  expect(r).toMatchObject({ code: "mention_no_access" })
  expect(r.mentions).toEqual([{ kind: "person", id: "eve" }, { kind: "person", id: "ghost" }]) // dia can read: not listed; a ghost looks the same as eve
  expect(await run(w.comments.list(ana, a))).toEqual([])
  expect(await inboxOf(eve, a)).toEqual([])
  // an agent that does not reach the artifact is no different
  expect(await code(w.comments.startThread(caio, a, { anchor: el(), body: `@[agent:${w.agent}]` }))).toBe("mention_no_access")
  // a reply with a bad mention leaves the thread as it was
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "ok" }))
  expect(await code(w.comments.reply(caio, a, t.id, "@[person:eve]"))).toBe("mention_no_access")
  expect((await run(w.comments.list(ana, a)))[0]!.count).toBe(1)
})

test("an admin with implicit edit access can be mentioned without a share row; a member with none still cannot", async () => {
  const a = await make() // bia is an admin: she edits ana's artifact with no row (level `edit` from her role)
  const asTeam = <A>(e: Effect.Effect<A, CommentRefused>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true, role: (id) => (id === "bia" ? "admin" : "member") })))
  const t = await asTeam(w.comments.startThread(caio, a, { anchor: el(), body: "look @[person:bia]" }))
  expect(t.comments[0]!.mentions).toEqual([{ kind: "person", id: "bia" }])
  expect((await inboxOf(bia, a)).length).toBe(1)
  // without the directory's role she is a member: no row, no access
  expect(await code(w.comments.startThread(caio, a, { anchor: el(), body: "@[person:bia]" }))).toBe("mention_no_access")
  expect(await Effect.runPromise(Effect.flip(w.comments.reply(caio, a, t.id, "@[person:eve]").pipe(Effect.provideService(People, { exists: () => true, role: () => "member" }))).pipe(Effect.map((r) => r.code)))).toBe("mention_no_access")
})

test("mentions and replies reach the inbox; a person who loses access no longer sees them; reading marks them", async () => {
  const a = await make()
  await svcRun(w.svc.writer.setShare(ana, a, { workspace: "none", agents: "none", rows: [{ subject: "person", id: "caio", level: "comment" }, { subject: "person", id: "dia", level: "comment" }] }))
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "hey @[person:ana], also @[person:caio]" })) // self mention tells no one
  expect(t.comments[0]!.mentions).toEqual([{ kind: "person", id: "ana" }, { kind: "person", id: "caio" }])
  expect(await inboxOf(caio, a)).toEqual([])
  const entries = await inboxOf(ana, a)
  expect(entries).toEqual([{ comment: t.comments[0]!.id, thread: t.id, artifact: a, kind: "mention", by: { kind: "person", id: "caio" }, snippet: "hey @ana, also @caio", at: expect.any(Number), read: false }])
  await run(w.comments.reply(ana, a, t.id, "answer for @[person:dia]"))
  expect((await inboxOf(caio, a)).map((e) => e.kind)).toEqual(["reply"]) // the one who started it hears the reply
  expect((await inboxOf(dia, a)).map((e) => e.kind)).toEqual(["mention"])
  await run(w.comments.reply(dia, a, t.id, "thanks @[person:ana]"))
  expect((await inboxOf(ana, a)).map((e) => e.kind)).toEqual(["mention", "mention"]) // named: one entry, the mention, not two
  await run(w.comments.markRead(ana, [entries[0]!.comment]))
  expect((await inboxOf(ana, a)).map((e) => e.read).sort()).toEqual([false, true])
  await run(w.comments.markRead(ana))
  expect((await inboxOf(ana, a)).every((e) => e.read)).toBe(true)
  // the share is taken back: nothing of that artifact shows
  await svcRun(w.svc.writer.setShare(ana, a, { workspace: "none", agents: "none", rows: [] }))
  expect(await inboxOf(dia, a)).toEqual([])
  expect(await inboxOf(caio, a)).toEqual([])
})

test("editing a comment keeps the mentions that stay, adds the new ones and drops the removed", async () => {
  const a = await make()
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "@[person:ana] and @[person:dia]" }))
  await run(w.comments.markRead(ana))
  const edited = await run(w.comments.edit(caio, a, t.id, t.comments[0]!.id, "@[person:ana] only"))
  expect(edited.comments[0]!.mentions).toEqual([{ kind: "person", id: "ana" }])
  expect((await inboxOf(ana, a))[0]!.read).toBe(true) // still named: stays read
  expect(await inboxOf(dia, a)).toEqual([])
  expect(await code(w.comments.edit(caio, a, t.id, t.comments[0]!.id, "@[person:eve]"))).toBe("mention_no_access")
})

test("an agent comments as itself, at the level its artifact gives it", async () => {
  const mine = await svcRun(w.svc.writer.create({ type: "agent", id: w.agent, chatId: null }, { kind: "board", title: "Agent board" }))
  const agent: Principal = { type: "agent", id: w.agent, chatId: null }
  const t = await run(w.comments.startThread(agent, mine.id, { anchor: el(), body: "noted" }))
  expect(t.author).toEqual({ kind: "agent", id: w.agent })
  // an agent that did not make it and has no reach gets not found
  const theirs = await make()
  expect(await code(w.comments.list(agent, theirs))).toBe("not_found")
  expect(await inboxOf(agent, theirs)).toEqual([])
})

test("orphan: an editor marks a thread whose target is gone; a commenter cannot; it stays and keeps its quote", async () => {
  const a = await make()
  const t = await run(w.comments.startThread(caio, a, { anchor: { kind: "board", v: 1, element: "e9", quote: "Launch plan" }, body: "x" }))
  expect(await code(w.comments.setOrphaned(caio, a, t.id, true))).toBe("view_only")
  const o = await run(w.comments.setOrphaned(ana, a, t.id, true))
  expect(o).toMatchObject({ orphaned: true, lastAt: t.lastAt, anchor: { quote: "Launch plan" } })
  expect((await run(w.comments.setOrphaned(ana, a, t.id, false))).orphaned).toBe(false)
})

test("move: the author or an editor drags a board pin; a viewer or another commenter cannot; only board to board; the anchor is validated", async () => {
  const a = await make()
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "pin" }))
  const to: Anchor = { kind: "board", v: 1, point: { x: 7, y: 8 } }
  const moved = await run(w.comments.move(caio, a, t.id, to)) // the author
  expect(moved).toMatchObject({ anchor: to, rev: t.rev + 1 })
  expect(moved.lastAt).toBeGreaterThanOrEqual(t.lastAt)
  expect((await run(w.comments.move(ana, a, t.id, el("e2")))).anchor).toMatchObject({ element: "e2" }) // an editor
  expect(await code(w.comments.move(dia, a, t.id, to))).toBe("view_only")
  expect(await code(w.comments.move(eve, a, t.id, to))).toBe("not_found")
  expect(await code(w.comments.move(ana, a, t.id, range()))).toBe("anchor_unsupported") // not a board anchor
  expect(await code(w.comments.move(ana, a, t.id, { kind: "board", v: 1 } as Anchor))).toBe("anchor_invalid")
  expect((await run(w.comments.list(ana, a)))[0]!.anchor).toMatchObject({ element: "e2" })
  // a commenter who did not start the thread cannot move it
  const other = person("fim")
  await svcRun(w.svc.writer.setShare(ana, a, { workspace: "none", agents: "none", rows: [{ subject: "person", id: "caio", level: "comment" }, { subject: "person", id: "fim", level: "comment" }] }))
  expect(await code(w.comments.move(other, a, t.id, to))).toBe("forbidden")
})

test("a trashed artifact takes no new comments but keeps the old ones; deleting it deletes them; restoring leaves them", async () => {
  const a = await make()
  const t = await run(w.comments.startThread(caio, a, { anchor: el(), body: "keep me" }))
  await svcRun(w.svc.writer.trash(ana, a))
  expect(await code(w.comments.reply(caio, a, t.id, "x"))).toBe("not_found")
  expect((await run(w.comments.list(caio, a))).length).toBe(1)
  await svcRun(w.svc.writer.untrash(ana, a))
  expect((await run(w.comments.list(caio, a))).length).toBe(1)
  await svcRun(w.svc.writer.remove(ana, a))
  expect(await Effect.runPromise(w.store.commentThreadsOf(a, { limit: 10 }))).toEqual([])
  expect(await Effect.runPromise(w.store.commentsOfThreads([t.id]))).toEqual([])
  expect(await inboxOf(caio, a)).toEqual([])
})

test("every change is announced as ThreadsChanged with the thread and its revision, never content", async () => {
  const a = await make()
  const seen = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const queue = yield* PubSub.subscribe(changes)
        const t = yield* w.comments.startThread(caio, a, { anchor: el(), body: "secret words" })
        yield* w.comments.reply(ana, a, t.id, "more")
        yield* w.comments.setStatus(ana, a, t.id, "resolved")
        return { thread: t.id, events: (yield* PubSub.takeAll(queue)).filter((c): c is ThreadsChanged => c.list === "threads") }
      })
    )
  )
  expect(seen.events.filter((s) => s.artifact === a).map((s) => [s.thread, s.version])).toEqual([[seen.thread, 1], [seen.thread, 2], [seen.thread, 3]])
  expect(JSON.stringify(seen.events)).not.toContain("secret")
})

test("writes are rate limited per actor; reads and other actors are not", async () => {
  const a = await make()
  const limited = makeCommentService(w.store, w.svc.reader, { person: (() => { let n = 0; return () => ++n <= 3 })(), agent: () => true })
  for (let i = 0; i < 3; i++) await run(limited.startThread(caio, a, { anchor: el(`r${i}`), body: "x" }))
  expect(await code(limited.startThread(caio, a, { anchor: el("r9"), body: "x" }))).toBe("rate_limited")
  expect((await run(limited.list(caio, a))).length).toBe(3)
})

test("since keeps the threads changed after a moment, newest activity first", async () => {
  const a = await make()
  const one = await run(w.comments.startThread(caio, a, { anchor: el("s1"), body: "a" }))
  await Bun.sleep(5)
  const mark = Date.now()
  await Bun.sleep(5)
  const two = await run(w.comments.startThread(caio, a, { anchor: el("s2"), body: "b" }))
  expect((await run(w.comments.list(ana, a))).map((t) => t.id)).toEqual([two.id, one.id])
  expect((await run(w.comments.list(ana, a, { since: mark }))).map((t) => t.id)).toEqual([two.id])
})
