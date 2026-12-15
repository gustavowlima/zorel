// The routes of references (spec 044 embedded references), raw like the other byte routes. Signed in only (personOf); the access
// decision is the service's. A preview that is denied, missing, trashed or without its target is the same bare 404.
import { RefTargetKind, ResolveBody, RESOLVE_PATH } from "@zorel/contracts/refs"
import { Effect, Option, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { personOf } from "../person.ts"
import { rateLimiter } from "../rate-limit.ts"
import { clampWidth, DEFAULT_W } from "./render.ts"
import type { RefResolverShape } from "./service.ts"

const decodeBody = Schema.decodeUnknownOption(ResolveBody)
const isKind = Schema.is(RefTargetKind)
const idOnly = Schema.Struct({ id: Schema.String })
const notFound = () => HttpServerResponse.empty({ status: 404 })
const badRequest = () => HttpServerResponse.jsonUnsafe({ error: "bad_request" }, { status: 400 })
const tooMany = () => HttpServerResponse.empty({ status: 429 })

// An SVG shown as an image runs nothing; the headers say so anyway. `no-cache` = revalidate (and so re-check access) every time.
const IMAGE_HEADERS = { "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "referrer-policy": "no-referrer", "cache-control": "private, no-cache" } as const

/** `kind:id` -> a target; undefined for a malformed one. The id may hold colons: only the first splits. */
const parseTarget = (raw: string | null) => {
  if (raw === null) return { ok: true as const, target: undefined }
  const at = raw.indexOf(":")
  const [kind, id] = [raw.slice(0, at), raw.slice(at + 1)]
  return at > 0 && isKind(kind) && id.length >= 1 && id.length <= 128 ? { ok: true as const, target: { kind, id } } : { ok: false as const }
}

export const refRoutes = (refs: RefResolverShape, limits = { resolve: rateLimiter(120), preview: rateLimiter(600) }) => [
  HttpRouter.add("POST", RESOLVE_PATH, Effect.gen(function* () {
    const who = yield* personOf
    const body = decodeBody(yield* Effect.orElseSucceed((yield* HttpServerRequest.HttpServerRequest).json, () => undefined))
    if (Option.isNone(body)) return badRequest()
    if (!limits.resolve(who.id)) return tooMany()
    return HttpServerResponse.jsonUnsafe({ refs: yield* refs.resolve(who, body.value.refs) })
  }).pipe(Effect.orDie)),
  HttpRouter.add("GET", "/api/artifacts/:id/preview", Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(idOnly)
    const req = yield* HttpServerRequest.HttpServerRequest
    const q = new URL(req.url, "http://x").searchParams
    const target = parseTarget(q.get("target"))
    const v = q.get("v") === null ? undefined : Number(q.get("v"))
    if (!target.ok || (v !== undefined && !Number.isInteger(v))) return badRequest()
    const who = yield* personOf
    if (!limits.preview(who.id)) return tooMany()
    const shown = yield* refs.preview(who, id, { target: target.target, w: q.get("w") === null ? DEFAULT_W : clampWidth(Number(q.get("w"))), v }).pipe(Effect.option)
    if (shown._tag === "None") return notFound()
    const etag = `"${shown.value.etag}-${shown.value.image.w}"`
    const headers = { ...IMAGE_HEADERS, etag, "content-type": "image/svg+xml" }
    if (req.headers["if-none-match"] === etag) return HttpServerResponse.fromWeb(new Response(null, { status: 304, headers }))
    return HttpServerResponse.fromWeb(new Response(shown.value.image.svg, { status: 200, headers }))
  }).pipe(Effect.orDie)),
  HttpRouter.add("GET", "/api/artifacts/:id/used-in", Effect.gen(function* () {
    const { id } = yield* HttpRouter.schemaPathParams(idOnly)
    const used = yield* Effect.flatMap(personOf, (who) => refs.usedIn(who, id)).pipe(Effect.option)
    return used._tag === "None" ? notFound() : HttpServerResponse.jsonUnsafe(used.value)
  }).pipe(Effect.orDie))
] as const
