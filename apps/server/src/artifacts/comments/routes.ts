// The comment routes (specs/044-artifacts/comments.md), raw like the refs routes and registered with them in artifacts/routes.ts,
// so the guard's one canonical path covers them. Signed in only (personOf); the access decision is the service's, and a
// denied or missing artifact is the same 404 body. Errors answer `{ error, message }` with the codes of contracts/comments.
import { Anchor, type CommentError, INBOX_PATH, MarkRead, ThreadStatus } from "@zorel/contracts/comments"
import { Effect, Option, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { personOf } from "../person"
import type { Principal } from "../service"
import type { CommentRefused, CommentServiceShape } from "./service"

const STATUS: Readonly<Record<CommentError, number>> = {
  bad_request: 400, not_found: 404, view_only: 403, forbidden: 403, anchor_invalid: 400, anchor_unsupported: 400, body_invalid: 400, mention_no_access: 400, rate_limited: 429
}
const failed = (e: CommentRefused) => HttpServerResponse.jsonUnsafe({ error: e.code, message: e.message, ...(e.mentions && { mentions: e.mentions }) }, { status: STATUS[e.code] })
const badRequest = () => HttpServerResponse.jsonUnsafe({ error: "bad_request", message: "The request is not valid." }, { status: 400 })

// The body is left to comment-core (`checkBody`) so a too long or empty comment says `body_invalid`, not just "bad request".
const NewThread = Schema.Struct({ anchor: Anchor, body: Schema.Unknown })
const Reply = Schema.Struct({ body: Schema.Unknown })
const Move = Schema.Struct({ anchor: Anchor })
const Orphan = Schema.Struct({ orphaned: Schema.Boolean })
const decode = <S extends Schema.Top & { readonly DecodingServices: never }>(schema: S) => {
  const read = Schema.decodeUnknownOption(schema)
  return Effect.map(Effect.flatMap(HttpServerRequest.HttpServerRequest, (req) => Effect.orElseSucceed(req.json, () => undefined)), (raw) => read(raw))
}
const params = Schema.Struct({ id: Schema.String, t: Schema.optionalKey(Schema.String), c: Schema.optionalKey(Schema.String) })
const isStatus = Schema.is(ThreadStatus)
const isId = (s: string | undefined): s is string => s !== undefined && s.length >= 1 && s.length <= 128

export const commentRoutes = (comments: CommentServiceShape) => {
  /** One route: who asks, the ids from the path, then the service's answer or its refusal. */
  const add = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: `/${string}`, run: (who: Principal, ids: { id: string; t: string; c: string }) => Effect.Effect<HttpServerResponse.HttpServerResponse, CommentRefused, HttpServerRequest.HttpServerRequest>) =>
    HttpRouter.add(method, path, Effect.gen(function* () {
      const who = yield* personOf
      const p = yield* HttpRouter.schemaPathParams(params)
      if (!isId(p.id) || (p.t !== undefined && !isId(p.t)) || (p.c !== undefined && !isId(p.c))) return badRequest()
      return yield* run(who, { id: p.id, t: p.t ?? "", c: p.c ?? "" }).pipe(Effect.catchTag("CommentRefused", (e) => Effect.succeed(failed(e))))
    }).pipe(Effect.orDie))
  const ok = (body: unknown) => HttpServerResponse.jsonUnsafe(body)
  const withBody = <A>(schema: Schema.Top & { readonly DecodingServices: never; readonly Type: A }, use: (body: A) => Effect.Effect<HttpServerResponse.HttpServerResponse, CommentRefused>) =>
    Effect.flatMap(decode(schema), (body) => (Option.isNone(body) ? Effect.succeed(badRequest()) : use(body.value as A)))
  const T = "/api/artifacts/:id/threads"

  return [
    add("GET", T, (who, { id }) =>
      Effect.gen(function* () {
        const q = new URL((yield* HttpServerRequest.HttpServerRequest).url, "http://x").searchParams
        const status = q.get("status")
        const since = q.get("since")
        if ((status !== null && !isStatus(status)) || (since !== null && !Number.isInteger(Number(since)))) return badRequest()
        return ok({ threads: yield* comments.list(who, id, { ...(status !== null && isStatus(status) && { status }), ...(since !== null && { since: Number(since) }) }) })
      })),
    add("POST", T, (who, { id }) => withBody(NewThread, (b) => Effect.map(comments.startThread(who, id, b), ok))),
    add("POST", `${T}/:t/comments`, (who, { id, t }) => withBody(Reply, (b) => Effect.map(comments.reply(who, id, t, b.body), ok))),
    add("PATCH", `${T}/:t/comments/:c`, (who, { id, t, c }) => withBody(Reply, (b) => Effect.map(comments.edit(who, id, t, c, b.body), ok))),
    add("DELETE", `${T}/:t/comments/:c`, (who, { id, t, c }) => Effect.map(comments.remove(who, id, t, c), (thread) => ok({ thread }))),
    add("DELETE", `${T}/:t`, (who, { id, t }) => Effect.map(comments.removeThread(who, id, t), () => ok({}))),
    add("POST", `${T}/:t/resolve`, (who, { id, t }) => Effect.map(comments.setStatus(who, id, t, "resolved"), ok)),
    add("POST", `${T}/:t/reopen`, (who, { id, t }) => Effect.map(comments.setStatus(who, id, t, "open"), ok)),
    add("PUT", `${T}/:t/anchor`, (who, { id, t }) => withBody(Move, (b) => Effect.map(comments.move(who, id, t, b.anchor), ok))),
    add("PUT", `${T}/:t/orphan`, (who, { id, t }) => withBody(Orphan, (b) => Effect.map(comments.setOrphaned(who, id, t, b.orphaned), ok))),
    HttpRouter.add("GET", INBOX_PATH, Effect.gen(function* () {
      return ok({ entries: yield* Effect.flatMap(personOf, (who) => comments.inbox(who)) })
    }).pipe(Effect.orDie)),
    HttpRouter.add("POST", `${INBOX_PATH}/read`, Effect.gen(function* () {
      const who = yield* personOf
      const body = yield* decode(MarkRead)
      if (Option.isNone(body)) return badRequest()
      yield* comments.markRead(who, body.value.comments)
      return ok({})
    }).pipe(Effect.orDie))
  ] as const
}
