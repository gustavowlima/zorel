// Comments on artifacts (specs/044-artifacts/comments.md): threads anchored to a place, replies, resolve and reopen. A comment
// stores an address (an anchor), never a copy of content, and lives outside the artifact's Yjs document. The rules (body,
// mentions, anchors, the status machine) are packages/comment-core; this file is only the wire.
import { Schema } from "effect"

export const MAX_BODY = 4000
export const MAX_QUOTE = 300
/** The most threads a list answers; an artifact with more is read with `since`. */
export const MAX_THREADS = 500

const Id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128))
const Millis = Schema.Number.check(Schema.isInt())
// Longer text is cut by the server (MAX_QUOTE), not refused: a selection can be any length.
const Quote = Schema.optionalKey(Schema.String)
const V = Schema.Number.check(Schema.isInt())

export const Author = Schema.Struct({ kind: Schema.Literals(["person", "agent"]), id: Id }).annotate({ identifier: "CommentAuthor" })
export type Author = typeof Author.Type

/** Per kind. A document range is two Yjs relative positions (base64), so it follows concurrent edits; a block is a block id. */
export const DocAnchor = Schema.Struct({
  kind: Schema.Literal("document"),
  v: V,
  range: Schema.optionalKey(Schema.Struct({ start: Schema.String.check(Schema.isMaxLength(1024)), end: Schema.String.check(Schema.isMaxLength(1024)) })),
  block: Schema.optionalKey(Id),
  quote: Quote
})
/** A board element or frame by id, with an optional world point (a pin on empty canvas). Ids are tolerated when gone: the thread is then orphaned. */
export const BoardAnchor = Schema.Struct({
  kind: Schema.Literal("board"),
  v: V,
  element: Schema.optionalKey(Id),
  frame: Schema.optionalKey(Id),
  point: Schema.optionalKey(Schema.Struct({ x: Schema.Number.check(Schema.isFinite()), y: Schema.Number.check(Schema.isFinite()) })),
  quote: Quote
})
/** A sheet cell (row, col) or a range of cells (to rowEnd, colEnd), by ids; a table record, or one field of it. */
export const SheetAnchor = Schema.Struct({ kind: Schema.Literal("sheet"), v: V, tab: Id, row: Id, col: Id, rowEnd: Schema.optionalKey(Id), colEnd: Schema.optionalKey(Id), quote: Quote })
export const TableAnchor = Schema.Struct({ kind: Schema.Literal("table"), v: V, record: Id, field: Schema.optionalKey(Id), quote: Quote })
export const Anchor = Schema.Union([DocAnchor, BoardAnchor, SheetAnchor, TableAnchor]).annotate({ identifier: "CommentAnchor" })
export type Anchor = typeof Anchor.Type

export const MentionRef = Schema.Struct({ kind: Schema.Literals(["person", "agent"]), id: Id })
export type MentionRef = typeof MentionRef.Type

export const Comment = Schema.Struct({
  id: Id,
  thread: Id,
  author: Author,
  body: Schema.String,
  createdAt: Millis,
  editedAt: Schema.optionalKey(Millis),
  mentions: Schema.Array(MentionRef)
}).annotate({ identifier: "Comment" })
export type Comment = typeof Comment.Type

export const ThreadStatus = Schema.Literals(["open", "resolved"])
export type ThreadStatus = typeof ThreadStatus.Type

export const Thread = Schema.Struct({
  id: Id,
  artifact: Id,
  anchor: Anchor,
  author: Author,
  status: ThreadStatus,
  /** The target is gone (text deleted, element removed): the thread stays, shows its quote, never re-anchors. */
  orphaned: Schema.Boolean,
  resolvedBy: Schema.optionalKey(Author),
  resolvedAt: Schema.optionalKey(Millis),
  createdAt: Millis,
  lastAt: Millis,
  /** Grows with every change of the thread; what `ThreadsChanged.version` carries. */
  rev: Schema.Number.check(Schema.isInt()),
  count: Schema.Number.check(Schema.isInt()),
  comments: Schema.Array(Comment)
}).annotate({ identifier: "CommentThread" })
export type Thread = typeof Thread.Type

export const ThreadList = Schema.Struct({ threads: Schema.Array(Thread) })
/** Deleting the last comment of a thread deletes the thread: `thread` is then null. */
export const DeleteAnswer = Schema.Struct({ thread: Schema.NullOr(Thread) })
export type ThreadList = typeof ThreadList.Type

const Body = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_BODY))
export const NewThreadBody = Schema.Struct({ anchor: Anchor, body: Body })
export const BodyOnly = Schema.Struct({ body: Body })
/** Moves a board pin: the new anchor (board only, both before and after). */
export const MoveThreadBody = Schema.Struct({ anchor: Anchor })
export type MoveThreadBody = typeof MoveThreadBody.Type
export const OrphanBody = Schema.Struct({ orphaned: Schema.Boolean })
/** `status` filters; `since` (ms) keeps the threads changed after that moment. */
export const ThreadQuery = Schema.Struct({ status: Schema.optionalKey(ThreadStatus), since: Schema.optionalKey(Millis) })

/** The ones the web shows in the notifications: a mention, or a reply in a thread the person took part in. */
export const InboxEntry = Schema.Struct({
  comment: Id,
  thread: Id,
  artifact: Id,
  kind: Schema.Literals(["mention", "reply"]),
  by: Author,
  snippet: Schema.String,
  at: Millis,
  read: Schema.Boolean
}).annotate({ identifier: "CommentInboxEntry" })
export type InboxEntry = typeof InboxEntry.Type
export const InboxAnswer = Schema.Struct({ entries: Schema.Array(InboxEntry) })
export const MarkRead = Schema.Struct({ comments: Schema.optionalKey(Schema.Array(Id).check(Schema.isMaxLength(200))) })

/** The error codes a comment route answers `{ error, message }` with. */
export const COMMENT_ERRORS = ["bad_request", "not_found", "view_only", "forbidden", "anchor_invalid", "anchor_unsupported", "body_invalid", "mention_no_access", "rate_limited"] as const
export type CommentError = (typeof COMMENT_ERRORS)[number]
export const CommentFailure = Schema.Struct({ error: Schema.Literals(COMMENT_ERRORS), message: Schema.String, mentions: Schema.optionalKey(Schema.Array(MentionRef)) })

export const threadsPath = (artifact: string) => `/api/artifacts/${encodeURIComponent(artifact)}/threads`
export const INBOX_PATH = "/api/comments/inbox"
