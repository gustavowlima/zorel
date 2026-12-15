// Public link routes (spec 044). Management (create, list, revoke) is for signed-in people and checked inside the link
// service; the one public route, GET /api/public/artifacts/:token, carries no session, sets no cookie, and answers
// every refusal that is not about the password with the same bare 404. Rate limited per link and per address.
import { ArtifactAccessInvalid } from "@zorel/contracts/artifacts"
import { Effect, Option, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { personOf } from "./person.ts"
import { Peer } from "../access.ts"
import { failureCounter, rateLimiter } from "./rate-limit.ts"
import { sendOpened } from "./raw-routes.ts"
import type { LinksShape } from "./links.ts"

const New = Schema.Struct({ version: Schema.optional(Schema.Number), expiresAt: Schema.optional(Schema.Number), password: Schema.optional(Schema.String) })
const decodeNew = Schema.decodeUnknownOption(New)
const idOnly = Schema.Struct({ id: Schema.String })
const tokenOnly = Schema.Struct({ token: Schema.String })
const STATUS: Readonly<Record<string, number>> = { "artifact.sharing_forbidden": 403, "artifact.access_invalid": 400, "artifact.not_found": 404 }
const failed = (e: { readonly _tag: string; readonly message?: string }) => HttpServerResponse.jsonUnsafe({ error: e._tag, ...(e instanceof ArtifactAccessInvalid && { message: e.message }) }, { status: STATUS[e._tag] ?? 400 })
const notFound = () => HttpServerResponse.empty({ status: 404 })
// What each refusal answers: only the password and its limit differ from the bare 404.
const REFUSALS = {
  gone: notFound,
  password: () => HttpServerResponse.jsonUnsafe({ error: "password_required" }, { status: 401 }),
  limited: () => HttpServerResponse.empty({ status: 429 })
} as const
export const PASSWORD_HEADER = "x-zorel-link-password"

export const linkRoutes = (links: LinksShape, limits = { perLink: rateLimiter(120), perAddress: rateLimiter(240), wrongPasswords: failureCounter(10) }) => [
  // Member-readable switch (the storage status is admin only). A literal path beats /api/artifacts/:id in the router.
  HttpRouter.add("GET", "/api/artifacts/links-enabled", Effect.gen(function* () {
    yield* personOf
    return HttpServerResponse.jsonUnsafe({ enabled: links.enabled() })
  }).pipe(Effect.orDie)),
  HttpRouter.add("POST", "/api/artifacts/:id/links", Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(idOnly)
    const req = yield* HttpServerRequest.HttpServerRequest
    const body = decodeNew(yield* Effect.orElseSucceed(req.json, () => undefined))
    if (Option.isNone(body)) return HttpServerResponse.jsonUnsafe({ error: "bad_request" }, { status: 400 })
    return yield* Effect.flatMap(personOf, (who) => links.create(who, id, body.value)).pipe(Effect.match({ onSuccess: (r) => HttpServerResponse.jsonUnsafe(r, { status: 201 }), onFailure: failed }))
  }).pipe(Effect.orDie)),
  HttpRouter.add("GET", "/api/artifacts/:id/links", Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(idOnly)
    return yield* Effect.flatMap(personOf, (who) => links.list(who, id)).pipe(Effect.match({ onSuccess: (r) => HttpServerResponse.jsonUnsafe(r), onFailure: failed }))
  }).pipe(Effect.orDie)),
  HttpRouter.add("DELETE", "/api/artifact-links/:id", Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(idOnly)
    return yield* Effect.flatMap(personOf, (who) => links.revoke(who, id)).pipe(Effect.match({ onSuccess: () => HttpServerResponse.empty({ status: 204 }), onFailure: failed }))
  }).pipe(Effect.orDie)),
  HttpRouter.add("GET", "/api/public/artifacts/:token", Effect.gen(function* () {
    const { token } = yield* HttpRouter.schemaPathParams(tokenOnly)
    const req = yield* HttpServerRequest.HttpServerRequest
    const address = (yield* Peer)(req) // behind a reverse proxy, the client's address, not the proxy's
    if (!limits.perAddress(address)) return HttpServerResponse.empty({ status: 429 })
    const opened = yield* Effect.result(links.open(token, req.headers[PASSWORD_HEADER], limits.wrongPasswords))
    if (opened._tag === "Failure") {
      return REFUSALS[opened.failure.why]()
    }
    if (!limits.perLink(opened.success.linkId)) return HttpServerResponse.empty({ status: 429 })
    return yield* sendOpened(opened.success.opened, req)
  }).pipe(Effect.orDie))
] as const
