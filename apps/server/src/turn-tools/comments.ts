// Agent tools for comments (zorel_comments_read, zorel_comment_add, zorel_comment_resolve) (specs/044-artifacts/comments.md section 5).
// A tool never reaches storage: it asks a `CommentsPort` (ctx.ports.comments; live/agent-tools.ts backs it with CommentService), so
// access is the service's: the agent comments as itself, at the level the artifact gives it, and an artifact it may not open is
// "not found". A write tool takes a batch of at most 100; each item stands alone and every failure is `{index, code, message}`.
import { Anchor, type CommentError, type Thread } from "@zorel/contracts/comments"
import { anchorKey, anchorLabel, plainBody } from "@zorel/comment-core"
import { aliasesOf } from "@zorel/board-core"
import { parseA1Range } from "@zorel/sheet-core"
import { readWorkbook } from "@zorel/sheet-core/yjs"
import { readTable } from "@zorel/table-core/yjs"
import { Effect, Option, Schema } from "effect"
import { readBoard } from "../artifacts/kinds/board.ts"
import type { CommentRefused } from "../artifacts/comments/service.ts"
import { str, textResult, type ToolDef } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"
import { endStep, markWrite, runTool, startStep, type ToolEffect, ToolRefusal } from "./tool-effects.ts"

export interface CommentsPort {
  list(ctx: TurnToolCtx, artifact: string, filter: { readonly status?: "open" | "resolved" }): Effect.Effect<Thread[], CommentRefused>
  start(ctx: TurnToolCtx, artifact: string, input: { readonly anchor: Anchor; readonly body: string }): Effect.Effect<Thread, CommentRefused>
  reply(ctx: TurnToolCtx, artifact: string, thread: string, body: string): Effect.Effect<Thread, CommentRefused>
  setStatus(ctx: TurnToolCtx, artifact: string, thread: string, status: "open" | "resolved"): Effect.Effect<Thread, CommentRefused>
}

const MAX = 100
const artifact = { type: "string", description: "The artifact id (document, board, sheet or table)." }
const anchorHelp = `Where the comment points: a document {kind:"document", block:<block id>}; a board {kind:"board", element:<alias or id>} or {kind:"board", frame:<alias or id>}, optionally with point:{x,y} (an alias is n1, f2... as zorel_board_read shows). a sheet {kind:"sheet", cell:"B4"} or {kind:"sheet", range:"B4:C6"}, optionally with tab:<tab name> (the first tab by default); a table {kind:"table", record:<record id>}, optionally with field:<field name or id> for one cell of the record. quote: the words you are commenting on, so the thread is understood if its target is later deleted.`

export const COMMENT_TOOLS: ReadonlyArray<ToolDef> = [
  {
    name: "zorel_comments_read",
    description: "Read the comment threads of an artifact: each thread's id, status (open, resolved), where it points, whether its target is gone (orphaned), and its comments in order with who wrote them. status: open (default), resolved or all. anchor: only the threads on that place. Read before you comment, so you reply in a thread instead of starting a second one.",
    inputSchema: { type: "object", properties: { artifact, status: { type: "string", enum: ["open", "resolved", "all"] }, anchor: { type: "object" } }, required: ["artifact"] }
  },
  {
    name: "zorel_comment_add",
    description: `Add comments to an artifact (up to ${MAX}; each one stands alone and failures are listed with their index). Each item is {body} plus either thread (a reply, from zorel_comments_read) or anchor (a new thread). ${anchorHelp} body is plain text, at most 4000 characters; mention a person or agent as @[person:ID] or @[agent:ID] (only someone who can open the artifact). You comment as yourself; this needs comment access.`,
    inputSchema: { type: "object", properties: { artifact, comments: { type: "array", maxItems: MAX, items: { type: "object", properties: { thread: { type: "string" }, anchor: { type: "object" }, body: { type: "string" } }, required: ["body"] } } }, required: ["artifact", "comments"] }
  },
  {
    name: "zorel_comment_resolve",
    description: `Resolve (or with reopen: true, reopen) comment threads (up to ${MAX}). Editors may resolve any thread; otherwise only the thread's own author. A reply to a resolved thread reopens it.`,
    inputSchema: { type: "object", properties: { artifact, threads: { type: "array", maxItems: MAX, items: { type: "string" } }, reopen: { type: "boolean" } }, required: ["artifact", "threads"] }
  }
]

const withPort = (ctx: TurnToolCtx) => (ctx.ports.comments ? Effect.succeed(ctx.ports.comments) : Effect.fail(new ToolRefusal({ message: "Comments are not available in this session." })))
const said = (e: CommentRefused) => ({ code: e.code, message: e.message })
const decodeAnchor = Schema.decodeUnknownOption(Anchor)
const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const ALIAS = /^[a-z]\d+$/

type Refused = { readonly code: "anchor_invalid"; readonly message: string }
const bad = (message: string): Refused => ({ code: "anchor_invalid", message })

/** A board element or frame named by its alias (n1, f2) becomes its id: the thread must outlive the next read's aliases. Anything else passes unchanged. */
const boardIds = (ctx: TurnToolCtx, id: string, a: Record<string, unknown>): Effect.Effect<Record<string, unknown>, Refused> =>
  !ctx.ports.boards || ![a.element, a.frame].some((v) => typeof v === "string" && ALIAS.test(v))
    ? Effect.succeed(a)
    : Effect.scoped(
        ctx.ports.boards.open(ctx, id, false).pipe(
          Effect.map((b) => {
            const map = aliasesOf(readBoard(b.doc)).toId
            const swap = (v: unknown) => (typeof v === "string" ? (map.get(v) ?? v) : v)
            return { ...a, ...(a.element !== undefined && { element: swap(a.element) }), ...(a.frame !== undefined && { frame: swap(a.frame) }) }
          })
        )
      ).pipe(Effect.orElseSucceed(() => a)) // a board that cannot be read here: the service answers for the anchor as it is

/** A sheet cell or range given as A1 (`cell` / `range`, tab by name) becomes the tab, row and column ids. Ids pass unchanged. */
const sheetIds = (ctx: TurnToolCtx, id: string, a: Record<string, unknown>): Effect.Effect<Record<string, unknown>, Refused> => {
  const text = typeof a.cell === "string" ? a.cell : typeof a.range === "string" ? a.range : undefined
  const { cell: _c, range: _r, ...rest } = a
  if (text === undefined || !ctx.ports.sheets) return Effect.succeed(rest)
  return Effect.scoped(
    ctx.ports.sheets.open(ctx, id, "read").pipe(
      Effect.mapError(() => bad("The sheet could not be read.")),
      Effect.flatMap((room) =>
        Effect.try({
          try: () => {
            const wb = readWorkbook(room.doc)
            const r = parseA1Range(typeof a.tab === "string" && !text.includes("!") ? `${a.tab}!${text}` : text)
            const name = r.tab?.toLowerCase()
            const tab = name === undefined ? wb.tabs[wb.tabOrder[0]!] : wb.tabOrder.map((t) => wb.tabs[t]!).find((t) => t.name.toLowerCase() === name)
            if (!tab) throw bad(`There is no tab named "${r.tab}".`)
            const [row, col, rowEnd, colEnd] = [tab.rows[r.r1], tab.cols[r.c1], tab.rows[r.r2], tab.cols[r.c2]]
            if (!row || !col || !rowEnd || !colEnd) throw bad(`${text} is outside the sheet.`)
            const many = r.r1 !== r.r2 || r.c1 !== r.c2
            return { ...rest, tab: tab.id, row, col, ...(many && { rowEnd, colEnd }) }
          },
          catch: (e) => (typeof e === "object" && e !== null && "code" in e ? (e as Refused) : bad(e instanceof Error ? e.message : "The cell is not valid."))
        })
      )
    )
  )
}

/** A table field named by its name becomes its id. Anything else passes unchanged. */
const tableIds = (ctx: TurnToolCtx, id: string, a: Record<string, unknown>): Effect.Effect<Record<string, unknown>, Refused> =>
  typeof a.field !== "string" || !ctx.ports.tables
    ? Effect.succeed(a)
    : Effect.scoped(
        ctx.ports.tables.open(ctx, id, "read").pipe(
          Effect.map((room) => {
            const fields = readTable(room.doc).fields
            const f = fields.find((x) => x.id === a.field) ?? fields.find((x) => x.name.toLowerCase() === String(a.field).toLowerCase())
            return f ? { ...a, field: f.id } : a
          })
        )
      ).pipe(Effect.orElseSucceed(() => a))

/** What the agent said (aliases, A1, names) turned into the ids an anchor holds, by the artifact's kind: a dictionary, never a chain. */
const IDS: Readonly<Record<string, (ctx: TurnToolCtx, id: string, a: Record<string, unknown>) => Effect.Effect<Record<string, unknown>, Refused>>> = { board: boardIds, sheet: sheetIds, table: tableIds }
const withIds = (ctx: TurnToolCtx, id: string, a: Record<string, unknown>) => (typeof a.kind === "string" && Object.hasOwn(IDS, a.kind) ? IDS[a.kind]!(ctx, id, a) : Effect.succeed(a))

const line = (t: Thread, mine: string | undefined): string => {
  const head = `thread ${t.id} | ${t.status}${t.orphaned ? " | orphaned (its target is gone)" : ""} | ${anchorLabel(t.anchor)} | ${t.count} comment${t.count === 1 ? "" : "s"}`
  const who = (a: { kind: string; id: string }) => (a.kind === "agent" && a.id === mine ? "you" : `${a.kind} ${a.id}`)
  return [head, ...t.comments.map((c) => `  ${who(c.author)}: ${plainBody(c.body).replace(/\n/g, "\n    ")}`)].join("\n")
}

const read = (ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const id = str(args.artifact, 100)
    if (!id) return yield* new ToolRefusal({ message: "artifact is required." })
    const status = args.status === "resolved" || args.status === "all" ? args.status : "open"
    const port = yield* withPort(ctx)
    let threads = yield* port.list(ctx, id, status === "all" ? {} : { status }).pipe(Effect.mapError((e) => new ToolRefusal({ message: e.message })))
    if (obj(args.anchor)) {
      const wanted = decodeAnchor(yield* withIds(ctx, id, { v: 1, ...args.anchor }).pipe(Effect.mapError((e) => new ToolRefusal({ message: e.message }))))
      if (Option.isNone(wanted)) return yield* new ToolRefusal({ message: "anchor is not valid: see zorel_comment_add for its forms." })
      const key = anchorKey(wanted.value)
      threads = threads.filter((t) => anchorKey(t.anchor) === key)
    }
    return textResult(threads.length ? threads.map((t) => line(t, ctx.agent?.id)).join("\n\n") : `No ${status === "all" ? "" : `${status} `}threads.`)
  })

interface Failure { readonly index: number; readonly code: CommentError; readonly message: string }
const report = (verb: string, done: ReadonlyArray<string>, failed: ReadonlyArray<Failure>) =>
  textResult(`${done.length ? `${verb} ${done.length}: ${done.join(", ")}.` : `${verb} none.`}${failed.length ? `\nFailed ${failed.length}: ${JSON.stringify(failed)}` : ""}`, failed.length > 0 && done.length === 0)

const batch = (name: string, title: string, key: string) => (ctx: TurnToolCtx, args: Record<string, unknown>, each: (port: CommentsPort, item: unknown, id: string) => Effect.Effect<string, Omit<Failure, "index">>, verb: string): ToolEffect =>
  Effect.scoped(
    Effect.gen(function* () {
      const id = str(args.artifact, 100)
      const items = args[key]
      if (!id) return yield* new ToolRefusal({ message: "artifact is required." })
      if (!Array.isArray(items) || !items.length) return yield* new ToolRefusal({ message: `${key} must be a non-empty list.` })
      if (items.length > MAX) return yield* new ToolRefusal({ message: `too_many: at most ${MAX} per call, you sent ${items.length}. Split it.` })
      const port = yield* withPort(ctx)
      const s = yield* startStep(ctx, title, name)
      yield* markWrite(ctx)
      const done: string[] = []
      const failed: Failure[] = []
      for (const [index, item] of items.entries()) {
        const result = yield* Effect.result(each(port, item, id))
        if (result._tag === "Success") done.push(result.success)
        else failed.push({ index, ...result.failure })
      }
      yield* endStep(ctx, s, failed.length && !done.length ? "error" : "ok", `${done.length} done, ${failed.length} failed`)
      return report(verb, done, failed)
    })
  )

const add = (ctx: TurnToolCtx, args: Record<string, unknown>) =>
  batch("zorel_comment_add", "Comment", "comments")(ctx, args, (port, item, id) => {
    if (!obj(item) || typeof item.body !== "string") return Effect.fail({ code: "body_invalid" as const, message: "Each item needs a body (text)." })
    const thread = str(item.thread, 128)
    if (thread) return port.reply(ctx, id, thread, item.body).pipe(Effect.map((t) => `reply in ${t.id}`), Effect.mapError(said))
    if (!obj(item.anchor)) return Effect.fail({ code: "anchor_invalid" as const, message: "Each item needs a thread (to reply) or an anchor (to start one)." })
    const raw = item.anchor
    return Effect.gen(function* () {
      const anchor = decodeAnchor(yield* withIds(ctx, id, { v: 1, ...raw }))
      if (Option.isNone(anchor)) return yield* Effect.fail({ code: "anchor_invalid" as const, message: "The anchor is not valid: see this tool's description for its forms." })
      return yield* port.start(ctx, id, { anchor: anchor.value, body: item.body as string }).pipe(Effect.map((t) => `new thread ${t.id}`), Effect.mapError(said))
    })
  }, "Added")

const resolve = (ctx: TurnToolCtx, args: Record<string, unknown>) =>
  batch("zorel_comment_resolve", "Resolve comments", "threads")(ctx, args, (port, item, id) =>
    typeof item === "string" && item
      ? port.setStatus(ctx, id, item, args.reopen === true ? "open" : "resolved").pipe(Effect.map((t) => `${t.id} ${t.status}`), Effect.mapError(said))
      : Effect.fail({ code: "bad_request" as const, message: "Each thread is an id." }), args.reopen === true ? "Reopened" : "Resolved")

const HANDLERS: Readonly<Record<string, (ctx: TurnToolCtx, args: Record<string, unknown>) => ToolEffect>> = { zorel_comments_read: read, zorel_comment_add: add, zorel_comment_resolve: resolve }

export const comments: TurnToolModule = {
  defs: COMMENT_TOOLS,
  handle: (ctx, name, args) => {
    const call = HANDLERS[name]
    return runTool(call ? call(ctx, args) : Effect.fail(new ToolRefusal({ message: `Tool not available: ${name}` })))
  }
}
