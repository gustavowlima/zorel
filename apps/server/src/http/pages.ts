import { Api } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Store } from "../db.ts"
import { notFound, scopeOk, seen } from "../route-helpers.ts"
import { badRequest } from "./shared.ts"

// Knowledge pages (phase 3b): CRUD, pin, versions and restore. Every edit is a version.
export const PagesGroup = HttpApiBuilder.group(Api, "pages", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    return h
      .handle("list", () => Effect.flatMap(seen, (v) => Effect.map(store.pages(), (all) => all.filter((p) => !p.scope.startsWith("project:") || v.project(p.scope.slice(8))))))
      .handle("create", ({ payload }) => Effect.flatMap(scopeOk(store, payload.scope), (ok) => (ok ? store.savePage(payload) : badRequest())))
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const p = yield* store.page(params.id)
          if (!p) return yield* notFound()
          if (payload.pinned !== undefined) yield* store.pinPage(p.id, payload.pinned)
          if (payload.title !== undefined || payload.body !== undefined) return yield* store.savePage({ id: p.id, scope: p.scope, title: payload.title ?? p.title, body: payload.body ?? p.body })
          return (yield* store.page(p.id))!
        })
      )
      .handle("remove", ({ params }) => store.removePage(params.id))
      .handle("versions", ({ params }) =>
        Effect.flatMap(store.page(params.id), (p) => (p ? Effect.map(store.pageVersions(p.id), (vs) => vs.map(({ pageId: _, ...v }) => v)) : notFound()))
      )
      .handle("restore", ({ params }) =>
        Effect.gen(function* () {
          const p = yield* store.page(params.id)
          const v = p && (yield* store.pageVersions(p.id)).find((x) => x.n === params.n)
          if (!p || !v) return yield* notFound()
          return yield* store.savePage({ id: p.id, scope: p.scope, title: v.title, body: v.body })
        })
      )
  })
)
