// Admin routes for artifact storage (spec 044): the S3 settings, test, activate, the reconciler's report and the
// switch for public links. Raw JSON routes under /api/artifact-storage, admin or owner only (a member gets a 404, like
// an artifact they cannot see); answers never carry credentials or a stack trace.
import { Effect, Option, Schema } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Actor } from "#server/access/access"
import type { StorageShape } from "./storage"

const S3Body = Schema.Struct({ endpoint: Schema.String, bucket: Schema.String, region: Schema.optional(Schema.String), accessKeyId: Schema.String, secretAccessKey: Schema.String })
const Activate = Schema.Struct({ target: Schema.Literals(["disk", "s3"]) })
const Links = Schema.Struct({ enabled: Schema.Boolean })
const decodeS3 = Schema.decodeUnknownOption(S3Body)
const decodeActivate = Schema.decodeUnknownOption(Activate)
const decodeLinks = Schema.decodeUnknownOption(Links)

const json = (body: unknown, status = 200) => HttpServerResponse.jsonUnsafe(body, { status })
const bodyOf = (req: HttpServerRequest.HttpServerRequest) => Effect.orElseSucceed(req.json, () => undefined)
const bad = json({ error: "bad_request" }, 400)

// ponytail: a StorageInvalid carries a short, safe sentence written in storage.ts; it is the only text a client hears.
const answer = <E extends { readonly _tag: string; readonly message?: string }>(e: Effect.Effect<unknown, E>) =>
  Effect.match(e, { onSuccess: (v) => json(v), onFailure: (f) => json({ error: f._tag, message: f.message }, 400) })

export const storageRoutes = (storage: StorageShape) => {
  // Everything here is for admins; anyone else sees what a missing route shows.
  const admin = <A>(run: (req: HttpServerRequest.HttpServerRequest) => Effect.Effect<A, never, never>) =>
    Effect.gen(function* () {
      const who = yield* Actor
      if (who.role === "member") return HttpServerResponse.empty({ status: 404 })
      return yield* run(yield* HttpServerRequest.HttpServerRequest)
    }).pipe(Effect.orDie)
  const withBody = <A>(decode: (u: unknown) => Option.Option<A>, run: (a: A) => Effect.Effect<HttpServerResponse.HttpServerResponse>) => (req: HttpServerRequest.HttpServerRequest) =>
    Effect.flatMap(bodyOf(req), (raw) => Option.match(decode(raw), { onNone: () => Effect.succeed(bad), onSome: run }))

  return [
    HttpRouter.add("GET", "/api/artifact-storage", admin(() => Effect.map(storage.status(), (s) => json(s)))),
    HttpRouter.add("PUT", "/api/artifact-storage/s3", admin(withBody(decodeS3, (b) => answer(storage.configureS3(b))))),
    HttpRouter.add("POST", "/api/artifact-storage/test", admin(() => answer(storage.testS3()))),
    HttpRouter.add("POST", "/api/artifact-storage/activate", admin(withBody(decodeActivate, (b) => answer(storage.activate(b.target))))),
    HttpRouter.add("GET", "/api/artifact-storage/report", admin(() => Effect.map(storage.report(true), (r) => json(r)))),
    HttpRouter.add("POST", "/api/artifact-storage/reconcile", admin(() => Effect.map(storage.report(false), (r) => json(r)))),
    HttpRouter.add("PUT", "/api/artifact-storage/public-links", admin(withBody(decodeLinks, (b) => Effect.map(storage.setPublicLinks(b.enabled), (s) => json(s)))))
  ] as const
}
