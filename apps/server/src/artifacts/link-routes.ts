// Public link routes (spec 044). Management (create, list, revoke) is for signed-in people and checked inside the link
// service; the public routes, GET /api/public/artifacts/:token and what belongs to it (its pictures, a table file's rows),
// carry no session, set no cookie, and answer every refusal that is not about the password with the same bare 404. Rate
// limited per link and per address. The web app's /shared page reads them.
import { ArtifactAccessInvalid } from "@zorel/contracts/artifacts"
import { Effect, Option, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { personOf } from "./person"
import { Peer } from "#server/access/access"
import { failureCounter, rateLimiter } from "./rate-limit"
import { sendOpened } from "./raw-routes"
import { sendSheet } from "./sheet-routes"
import type { LinksShape } from "./links"
import type { Opened } from "./service"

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
/** What the page needs beside the bytes: the kind picks the viewer, the title names it (percent-encoded). */
export const KIND_HEADER = "x-zorel-kind"
export const TITLE_HEADER = "x-zorel-title"
export const PASSWORD_HEADER = "x-zorel-link-password"

interface Limits { readonly perLink: Limit; readonly perAddress: Limit; readonly parts: Limit; readonly wrongPasswords: ReturnType<typeof failureCounter> }
type Limit = ReturnType<typeof rateLimiter>
const partParams = Schema.Struct({ token: Schema.String, id: Schema.optional(Schema.String) })

/** A second read through an open link. `idOf`: what of the artifact it is (undefined: the artifact itself). */
const part = <E, R>(links: LinksShape, limits: Limits, idOf: (params: typeof partParams.Type) => string | undefined, send: (opened: Opened, req: HttpServerRequest.HttpServerRequest) => Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
  Effect.gen(function* () {
    const params = yield* HttpRouter.schemaPathParams(partParams)
    const req = yield* HttpServerRequest.HttpServerRequest
    if (!limits.parts((yield* Peer)(req))) return HttpServerResponse.empty({ status: 429 })
    const opened = yield* Effect.result(links.part(params.token, req.headers[PASSWORD_HEADER], idOf(params), limits.wrongPasswords))
    return opened._tag === "Failure" ? REFUSALS[opened.failure.why]() : yield* send(opened.success.opened, req)
  }).pipe(Effect.orDie)

export const linkRoutes = (links: LinksShape, limits: Limits = { perLink: rateLimiter(120), perAddress: rateLimiter(240), parts: rateLimiter(600), wrongPasswords: failureCounter(10) }) => [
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
    const { meta } = opened.success.opened
    return yield* sendOpened(opened.success.opened, req, { [KIND_HEADER]: meta.kind, [TITLE_HEADER]: encodeURIComponent(meta.title) })
  }).pipe(Effect.orDie)),
  HttpRouter.add("GET", "/api/public/artifacts/:token/sheet", part(links, limits, () => undefined, (opened) => sendSheet(opened))),
  HttpRouter.add("GET", "/api/public/artifacts/:token/parts/:id", part(links, limits, (params) => params.id, sendOpened))
] as const
