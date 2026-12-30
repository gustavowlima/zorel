// Comments on artifacts (specs/044-artifacts/comments.md): the threads of an artifact, a reply, an edit, resolve and reopen, and
// the inbox of mentions and replies. Access is the artifact's: a refused call is an EngineError whose `body` is `{ error, message }`
// with a code of COMMENT_ERRORS (`mention_no_access` also lists `mentions`); `commentError` reads it.
import { type Anchor, COMMENT_ERRORS, type CommentError, InboxAnswer, INBOX_PATH, Thread, ThreadList, type ThreadStatus, threadsPath } from "@zorel/contracts/comments"
import { Schema } from "effect"
import type { Client } from "../client"
import { EngineError } from "../client"

const Nothing = Schema.Struct({})

export const commentsApi = (client: Client) => {
  const one = (artifact: string, thread: string, tail = "") => `${threadsPath(artifact)}/${encodeURIComponent(thread)}${tail}`
  return {
    /** Every thread (newest activity first), each with its comments. `status` filters on the server; `since` (ms) keeps the ones changed after it. */
    list: (artifact: string, query: { status?: ThreadStatus; since?: number } = {}) => {
      const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString()
      return client.get(`${threadsPath(artifact)}${q ? `?${q}` : ""}`, ThreadList).then((answer) => answer.threads)
    },
    /** A new thread: the anchor (an address validated for the artifact's kind) and its first comment. */
    start: (artifact: string, input: { anchor: Anchor; body: string }) => client.post(threadsPath(artifact), input, Thread),
    reply: (artifact: string, thread: string, body: string) => client.post(one(artifact, thread, "/comments"), { body }, Thread),
    edit: (artifact: string, thread: string, comment: string, body: string) => client.patch(one(artifact, thread, `/comments/${encodeURIComponent(comment)}`), { body }, Thread),
    /** Only the author's own. The last comment of a thread takes the thread with it. */
    remove: (artifact: string, thread: string, comment: string) => client.remove(one(artifact, thread, `/comments/${encodeURIComponent(comment)}`)),
    /** The whole conversation, for whoever started it. */
    removeThread: (artifact: string, thread: string) => client.remove(one(artifact, thread)),
    resolve: (artifact: string, thread: string) => client.post(one(artifact, thread, "/resolve"), {}, Thread),
    reopen: (artifact: string, thread: string) => client.post(one(artifact, thread, "/reopen"), {}, Thread),
    /** Drags a board pin: the author or an editor moves it to a new board anchor. */
    move: (artifact: string, thread: string, anchor: Anchor) => client.put(one(artifact, thread, "/anchor"), { anchor }, Thread),
    /** An editor tells that the target of a thread is gone (or back): the server cannot see the live content. */
    setOrphaned: (artifact: string, thread: string, orphaned: boolean) => client.put(one(artifact, thread, "/orphan"), { orphaned }, Thread),
    /** Mentions of the person and replies in threads they took part in, newest first, the ones they may still read. */
    inbox: () => client.get(INBOX_PATH, InboxAnswer).then((answer) => answer.entries),
    markRead: (comments?: ReadonlyArray<string>) => client.post(`${INBOX_PATH}/read`, comments ? { comments } : {}, Nothing).then(() => undefined)
  }
}

const isCode = (v: unknown): v is CommentError => (COMMENT_ERRORS as ReadonlyArray<unknown>).includes(v)
/** What a refused comment call said: its code and words (and the people who cannot open the artifact, for a mention). Undefined when the failure was something else. */
export const commentError = (error: unknown): { code: CommentError; message: string; mentions?: ReadonlyArray<{ kind: "person" | "agent"; id: string }> } | undefined => {
  const body = error instanceof EngineError ? error.body : undefined
  if (typeof body !== "object" || body === null || !("error" in body) || !isCode(body.error)) return undefined
  const { message, mentions } = body as { message?: unknown; mentions?: unknown }
  return { code: body.error, message: typeof message === "string" ? message : "", ...(Array.isArray(mentions) && { mentions: mentions as never }) }
}
