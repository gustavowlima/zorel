import { Api } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { Store } from "../db"
import { Actor } from "#server/access/access"
import { Actions, Audit } from "#server/access/audit"
import { Runtime } from "../runtime"
import { exportBundle, importBundle, parseItems } from "#server/storage/bundle"
import { badRequest } from "./shared"

// Routines (phase 7): CRUD, run now, and the local webhook. Creating one opens its chat with its agent.
// Spec 023: copying items between workspaces (bundle.ts). Exporting is an admin's read on a team server; importing is
// the owner's alone (locally, the one person; on a team server, its owner).
export const WorkspaceGroup = HttpApiBuilder.group(Api, "workspace", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const audit = yield* Audit
    return h
      .handle("bundle", ({ query }) =>
        Effect.gen(function* () {
          const items = parseItems(query.items)
          if (!items) return yield* badRequest()
          return yield* exportBundle(store, items, (yield* Actor).id)
        })
      )
      .handle("importBundle", ({ payload }) =>
        Effect.gen(function* () {
          const actor = yield* Actor
          if (actor.role !== "owner") return yield* Effect.fail(new HttpApiError.Forbidden())
          const summary = yield* importBundle(store, payload, actor.id)
          // The runtime keeps its limits in memory: they follow the saved ones.
          if (payload.settings) yield* Effect.andThen(runtime.setMaxRunning(payload.settings.maxRunning), runtime.setMaxPerChat(payload.settings.maxPerChat))
          const { skipped, ...counts } = summary
          yield* audit.record(Actions.workspaceCopied, { target: { id: "workspace", name: "Workspace copy" }, after: { ...counts, skipped: skipped.length } })
          return summary
        })
      )
  })
)
