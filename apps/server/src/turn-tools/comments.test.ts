// The comment tools through the real CommentService over an in-memory store: the agent comments as itself, batches are capped and
// report {index, code, message}, a board alias becomes the element's id, and an artifact the agent may not open is "not found".
import { afterAll, beforeAll, expect, test } from "bun:test"
import { aliasesOf } from "@zorel/board-core"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Context, Effect, Exit, Layer, Scope } from "effect"
import * as Y from "yjs"
import { People } from "../access.ts"
import { buildArtifactService } from "../artifacts/artifact-service.ts"
import { singleBackend } from "../artifacts/blob-store/blob-store.ts"
import { diskBlobStore } from "../artifacts/blob-store/disk.ts"
import { makeCommentService } from "../artifacts/comments/service.ts"
import { KIND_ADAPTERS, type Author } from "../artifacts/kinds/index.ts"
import { readBoard } from "../artifacts/kinds/board.ts"
import { readWorkbook } from "@zorel/sheet-core/yjs"
import { readTable } from "@zorel/table-core/yjs"
import { Store } from "../db.ts"
import { commentsPort } from "../live/agent-tools.ts"
import type { ToolPorts, TurnToolCtx } from "./context.ts"
import { comments } from "./comments.ts"
import { answer } from "./tool-effects.ts"
import { ToolRefusal } from "./tool-effects.ts"

const root = mkdtempSync(join(tmpdir(), "zorel-comment-tools-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const scope = Scope.makeUnsafe()
afterAll(() => Effect.runPromise(Scope.close(scope, Exit.void)))
const svcRun = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true })))

const calls: string[] = []
const wired: { current: ToolPorts } = { current: {} }
const ctx = {
  get ports() { return wired.current },
  agent: { id: "" },
  chat: { id: "chat1" },
  person: "ana",
  row: { id: "run1" },
  step: (title: string) => Effect.sync(() => (calls.push(`step:${title}`), { id: "s" })),
  finish: (_s: unknown, status: string) => Effect.sync(() => void calls.push(`finish:${status}`)),
  onWrite: () => void calls.push("write")
} as unknown as TurnToolCtx
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await Effect.runPromise(answer(comments.handle(ctx, name, args)))
  return { text: ((r.content ?? [])[0] as { text: string }).text, error: r.isError === true }
}

let w!: { store: typeof Store.Service; svc: ReturnType<typeof buildArtifactService>; agent: string; board: string; sheet: string; table: string; sheetRoom: Y.Doc; tableRoom: Y.Doc; doc: string; foreign: string; elementId: string }
beforeAll(async () => {
  const store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  const svc = buildArtifactService({ store, blobs: singleBackend(diskBlobStore(join(root, "artifacts"))), dataDir: root, chatRoot: () => Effect.succeed(undefined) })
  const agent = (await Effect.runPromise(store.createAgent({ name: "Um", instructions: "x", model: "m" }))).id
  const asAgent = { type: "agent", id: agent, chatId: null } as const
  const board = (await svcRun(svc.writer.create(asAgent, { kind: "board", title: "Board" }))).id
  const doc = (await svcRun(svc.writer.create(asAgent, { kind: "document", title: "Doc" }))).id
  const foreign = (await svcRun(svc.writer.create({ type: "person", id: "ana", role: "member" }, { kind: "board", title: "Private" }))).id
  // the board the alias is read from: one note, which board-core calls n1
  const room = new Y.Doc()
  Y.applyUpdate(room, KIND_ADAPTERS.board.empty())
  await Effect.runPromise(KIND_ADAPTERS.board.apply(room, [{ op: "add", type: "note", text: "Launch" }], { type: "agent", id: agent } satisfies Author))
  const elementId = aliasesOf(readBoard(room)).toId.get("n1")!
  const sheet = (await svcRun(svc.writer.create(asAgent, { kind: "sheet", title: "Sheet" }))).id
  const table = (await svcRun(svc.writer.create(asAgent, { kind: "table", title: "Table" }))).id
  const sheetRoom = new Y.Doc()
  Y.applyUpdate(sheetRoom, KIND_ADAPTERS.sheet.empty())
  const tableRoom = new Y.Doc()
  Y.applyUpdate(tableRoom, KIND_ADAPTERS.table.empty())
  const service = makeCommentService(store, svc.reader)
  wired.current = {
    comments: commentsPort(service),
    sheets: { open: (_c, id) => (id === sheet ? Effect.succeed({ doc: sheetRoom, working: () => {} }) : Effect.fail(new ToolRefusal({ message: "no" }))) },
    tables: { open: (_c, id) => (id === table ? Effect.succeed({ doc: tableRoom, working: () => {} }) : Effect.fail(new ToolRefusal({ message: "no" }))) },
    boards: { open: (_c, id) => (id === board ? Effect.succeed({ doc: room }) : Effect.fail(new ToolRefusal({ message: "no" }))) }
  }
  ;(ctx as { agent: { id: string } }).agent.id = agent
  w = { store, svc, agent, board, sheet, table, sheetRoom, tableRoom, doc, foreign, elementId }
})

test("without the port the tools say comments are not available", async () => {
  const saved = wired.current
  wired.current = {}
  expect((await call("zorel_comments_read", { artifact: w.board })).text).toContain("not available")
  wired.current = saved
})

test("add starts threads on anchors (a board alias becomes the element id) and replies; read shows who wrote", async () => {
  const added = await call("zorel_comment_add", { artifact: w.board, comments: [{ anchor: { kind: "board", element: "n1", quote: "Launch" }, body: "Is this date firm?" }, { anchor: { kind: "board", point: { x: 5, y: 6 } }, body: "Pin" }] })
  expect(added).toMatchObject({ error: false })
  expect(added.text).toContain("Added 2:")
  expect(calls.slice(0, 3)).toEqual(["step:Comment", "write", "finish:ok"])
  const read = await call("zorel_comments_read", { artifact: w.board })
  expect(read.text).toContain('"Launch"')
  expect(read.text).toContain("you: Is this date firm?")
  expect(read.text).toContain("a point on the board")
  const threadId = /thread (\S+) \| open \| "Launch"/.exec(read.text)![1]!
  const stored = await Effect.runPromise(w.store.commentThreadsOf(w.board, { limit: 10 }))
  expect(stored.map((t) => JSON.parse(t.anchor).element).filter(Boolean)).toEqual([w.elementId]) // the id, not the alias
  const reply = await call("zorel_comment_add", { artifact: w.board, comments: [{ thread: threadId, body: "Replying to myself" }] })
  expect(reply.text).toContain(`reply in ${threadId}`)
  const byAnchor = await call("zorel_comments_read", { artifact: w.board, anchor: { kind: "board", element: "n1" } })
  expect(byAnchor.text).toContain("2 comments")
  expect(byAnchor.text).not.toContain("a point on the board")
})

test("a batch reports each failure with {index, code, message} and applies the rest", async () => {
  const r = await call("zorel_comment_add", {
    artifact: w.board,
    comments: [{ anchor: { kind: "board", frame: "f-1" }, body: "ok" }, { anchor: { kind: "board" }, body: "no target" }, { body: "no place" }, { anchor: { kind: "board", frame: "f-2" }, body: "x".repeat(4001) }, { thread: "missing", body: "x" }, 7]
  })
  expect(r.error).toBe(false) // one worked
  expect(r.text).toContain("Added 1:")
  const failed = JSON.parse(r.text.slice(r.text.indexOf("[")))
  expect(failed.map((f: { index: number; code: string }) => [f.index, f.code])).toEqual([[1, "anchor_invalid"], [2, "anchor_invalid"], [3, "body_invalid"], [4, "not_found"], [5, "body_invalid"]])
  expect(failed[0]).toMatchObject({ message: expect.stringContaining("element") })
  const none = await call("zorel_comment_add", { artifact: w.board, comments: [{ body: "x" }] })
  expect(none.error).toBe(true)
})

test("the batch is capped at 100 and an empty one is refused", async () => {
  const many = Array.from({ length: 101 }, (_, i) => ({ anchor: { kind: "board", frame: `f${i}` }, body: "x" }))
  expect((await call("zorel_comment_add", { artifact: w.board, comments: many })).text).toContain("too_many")
  expect((await call("zorel_comment_add", { artifact: w.board, comments: [] })).error).toBe(true)
  const hundred = await call("zorel_comment_add", { artifact: w.board, comments: many.slice(0, 100) })
  expect(hundred.text).toContain("Added 100:") // an agent's rate limit is higher than a person's: a full batch goes through
})

test("resolve and reopen in a batch; an unknown thread is listed", async () => {
  const read = await call("zorel_comments_read", { artifact: w.board, anchor: { kind: "board", point: { x: 5, y: 6 } } })
  const id = /thread (\S+)/.exec(read.text)![1]!
  const done = await call("zorel_comment_resolve", { artifact: w.board, threads: [id, "nope"] })
  expect(done.text).toContain(`Resolved 1: ${id} resolved`)
  expect(JSON.parse(done.text.slice(done.text.indexOf("[")))).toMatchObject([{ index: 1, code: "not_found" }])
  expect((await call("zorel_comments_read", { artifact: w.board, anchor: { kind: "board", point: { x: 5, y: 6 } } })).text).toContain("No open threads")
  expect((await call("zorel_comments_read", { artifact: w.board, status: "resolved", anchor: { kind: "board", point: { x: 5, y: 6 } } })).text).toContain("resolved")
  expect((await call("zorel_comment_resolve", { artifact: w.board, threads: [id], reopen: true })).text).toContain(`Reopened 1: ${id} open`)
})

test("an artifact the agent may not open is not found, for every tool", async () => {
  for (const [name, args] of [["zorel_comments_read", { artifact: w.foreign }], ["zorel_comment_add", { artifact: w.foreign, comments: [{ anchor: { kind: "board", frame: "f" }, body: "x" }] }], ["zorel_comment_resolve", { artifact: w.foreign, threads: ["t"] }]] as const) {
    const r = await call(name, args)
    expect([name, /not found|may not open/.test(r.text)]).toEqual([name, true])
  }
})

test("a document takes a block anchor; a sheet-style anchor is not valid for it", async () => {
  expect((await call("zorel_comment_add", { artifact: w.doc, comments: [{ anchor: { kind: "document", block: "b1", quote: "intro" }, body: "tighten this" }] })).text).toContain("Added 1:")
  const r = await call("zorel_comment_add", { artifact: w.doc, comments: [{ anchor: { kind: "sheet", tab: "t", row: "r", col: "c" }, body: "x" }] })
  expect(JSON.parse(r.text.slice(r.text.indexOf("[")))).toMatchObject([{ index: 0, code: "anchor_invalid" }])
})

test("a sheet cell or range given as A1 becomes row and column ids; a table field given by name becomes its id", async () => {
  const tab = readWorkbook(w.sheetRoom).tabs[readWorkbook(w.sheetRoom).tabOrder[0]!]!
  const added = await call("zorel_comment_add", { artifact: w.sheet, comments: [{ anchor: { kind: "sheet", cell: "B4" }, body: "check" }, { anchor: { kind: "sheet", range: "A1:B2", quote: "head" }, body: "range" }, { anchor: { kind: "sheet", cell: "ZZ9999" }, body: "far" }] })
  expect(added.text).toContain("Added 2:")
  expect(added.text).toContain("outside the sheet")
  const stored = (await Effect.runPromise(w.store.commentThreadsOf(w.sheet, { limit: 10 }))).map((t) => JSON.parse(t.anchor))
  expect(stored).toContainEqual({ kind: "sheet", v: 1, tab: tab.id, row: tab.rows[3], col: tab.cols[1] })
  expect(stored).toContainEqual({ kind: "sheet", v: 1, tab: tab.id, row: tab.rows[0], col: tab.cols[0], rowEnd: tab.rows[1], colEnd: tab.cols[1], quote: "head" })
  expect((await call("zorel_comments_read", { artifact: w.sheet, anchor: { kind: "sheet", cell: "B4" } })).text).toContain("check")
  const field = readTable(w.tableRoom).fields[0]!
  const record = readTable(w.tableRoom).records[0]?.id ?? "r1"
  await call("zorel_comment_add", { artifact: w.table, comments: [{ anchor: { kind: "table", record, field: field.name }, body: "this cell" }, { anchor: { kind: "table", record }, body: "this record" }] })
  const rows = (await Effect.runPromise(w.store.commentThreadsOf(w.table, { limit: 10 }))).map((t) => JSON.parse(t.anchor))
  expect(rows).toContainEqual({ kind: "table", v: 1, record, field: field.id })
  expect(rows).toContainEqual({ kind: "table", v: 1, record })
})
