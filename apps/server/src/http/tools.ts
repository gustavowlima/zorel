import { accountOf, forgetsTokens, isSignedIn, startSignIn } from "../oauth.ts"
import { Api, type ToolInfo } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { Store } from "../db.ts"
import { mcpEnv, mcpEnvName, mergeMcpEnv, oauthKey, Secrets } from "../secrets.ts"
import { Actor, LOCAL_ACTOR } from "../access.ts"
import { Actions, Audit, changed } from "../audit.ts"
import { Runtime } from "../runtime.ts"
import { optionsOf, toolState } from "../flows.ts"
import { permissionsOf } from "../permissions.ts"
import { resultText, Tools } from "../tools.ts"
import { notFound, projectOk } from "../route-helpers.ts"
import { decidable } from "../visibility.ts"
import { found } from "./shared.ts"

export const ToolsGroup = HttpApiBuilder.group(Api, "tools", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const { hub } = yield* Tools
    const runtime = yield* Runtime
    const audit = yield* Audit
    return h
      .handle("list", () => store.mcpServers())
      .handle("create", ({ payload: { env, ...input } }) =>
        Effect.gen(function* () {
          if (!(yield* projectOk(store, input.projectId))) return yield* notFound()
          if (input.auth === "oauth" && !input.url) return yield* new HttpApiError.BadRequest()
          const server = yield* store.createMcpServer({ ...input, auth: input.auth ?? "none", envKeys: Object.keys(env) })
          if (Object.keys(env).length) yield* Effect.promise(() => secrets.set(mcpEnvName(server.id), JSON.stringify(env))) // values only in the keychain
          yield* audit.record(Actions.mcpAdded, { target: server, after: { mode: server.mode, envKeys: Object.keys(env) } })
          return server
        })
      )
      .handle("update", ({ params, payload: { env, ...payload } }) =>
        Effect.gen(function* () {
          const before = yield* store.mcpServer(params.id)
          if (!before) return yield* notFound()
          const next = { ...before, name: payload.name ?? before.name, command: payload.command ?? before.command, args: payload.args ?? before.args, url: payload.url ?? before.url, auth: payload.auth ?? before.auth }
          // Checked on the result: the address may come from what's stored, not from this request.
          if (next.auth === "oauth" && !next.url) return yield* new HttpApiError.BadRequest()
          const merged = env && mergeMcpEnv(mcpEnv(secrets, params.id), env) // "" keeps the stored value (see mergeMcpEnv)
          yield* Effect.promise(async () => {
            await hub.close(params.id) // the open client may still use the old address or command; the next call connects again
            if (forgetsTokens(before, next)) await secrets.set(oauthKey(params.id, LOCAL_ACTOR.id), "")
            if (merged) await secrets.set(mcpEnvName(params.id), Object.keys(merged).length ? JSON.stringify(merged) : "")
          })
          const after = yield* found(store.updateMcpServer(params.id, { ...payload, ...(merged && { envKeys: Object.keys(merged) }) }))
          yield* audit.record(Actions.mcpUpdated, { target: after, ...changed(before, after, [...Object.keys(payload), ...(merged ? ["envKeys"] : [])]) })
          return after
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const server = yield* store.mcpServer(params.id)
          yield* Effect.promise(async () => {
            await hub.close(params.id)
            await secrets.set(mcpEnvName(params.id), "")
            await secrets.set(oauthKey(params.id, LOCAL_ACTOR.id), "")
          })
          yield* store.removeMcpServer(params.id)
          if (server) yield* audit.record(Actions.mcpRemoved, { target: server })
        })
      )
      .handle("inspect", ({ params }) =>
        Effect.flatMap(Effect.all([found(store.mcpServer(params.id)), Actor]), ([server, me]) =>
          Effect.promise(() =>
            hub.tools(server, me.id).then(
              (tools) => ({ tools: tools.map(({ name, description, cls }): ToolInfo => ({ name, description, cls })), error: null }),
              (e: unknown) => ({ tools: [], error: e instanceof Error ? e.message : String(e) })
            )
          )
        )
      )
      .handle("signIn", ({ params }) =>
        Effect.gen(function* () {
          const server = yield* found(store.mcpServer(params.id))
          if (server.auth !== "oauth" || !server.url) return yield* new HttpApiError.BadRequest()
          const url = server.url
          const me = (yield* Actor).id // each person signs in with their own account (spec 030)
          const authorizeUrl = yield* Effect.tryPromise(() => startSignIn(secrets, server.id, url, me)).pipe(
            Effect.tapError((e) => Effect.logWarning("oauth sign-in failed", server.name, e)),
            Effect.mapError(() => new HttpApiError.BadRequest())
          )
          yield* Effect.promise(() => hub.close(server.id, me))
          return { authorizeUrl }
        })
      )
      // The signed-in person's own accounts (spec 030): which connectors they signed in to, with the account's e-mail.
      .handle("signedIn", () =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          const all = yield* store.mcpServers()
          const mine = all.filter((s) => s.auth === "oauth" && isSignedIn(secrets, s.id, me))
          const accounts = Object.fromEntries(mine.flatMap((s) => {
            const email = accountOf(secrets, s.id, me)
            return email ? [[s.id, email] as const] : []
          }))
          return { signedIn: mine.map((s) => s.id), refused: all.filter((s) => hub.refused(s.id, me)).map((s) => s.id), accounts }
        })
      )
      // A device approves only with its signature (spec 014 FR-014): its signed route (devices.ts), or this one with the
      // generic signature (capabilities.ts). Unsigned it answers as missing, like the socket's decide, so a stolen
      // session token alone can't approve anything.
      .handle("decide", ({ params, payload }) =>
        Effect.gen(function* () {
          const actor = yield* Actor
          if ((actor.device && !actor.signed) || !(yield* decidable(actor, params.id))) return yield* notFound()
          yield* runtime.decide(params.id, payload.approve ? "approved" : "denied", undefined, undefined, payload.actionHash).pipe(Effect.catchTag("ApprovalNotFound", () => notFound()))
          yield* store.setApprovalDecider(params.id, actor.id)
        })
      )
      // Spec 013: the step picker's list, each tool with whether this agent can use it now.
      .handle("catalog", ({ params, query }) =>
        Effect.gen(function* () {
          const server = yield* found(store.mcpServer(params.id))
          const agent = yield* found(store.agent(query.agentId))
          const perms = permissionsOf(agent)
          const connectors = hub.as((yield* Actor).id)
          return yield* Effect.promise(() =>
            connectors.tools(server).then(
              (tools) => ({ tools: tools.map((t) => ({ name: t.name, description: t.description, cls: t.cls, inputSchema: t.inputSchema, ...(t.outputSchema && { outputSchema: t.outputSchema }), state: toolState(server, connectors.refused(server.id), t, perms) })), error: null }),
              (e: unknown) => ({ tools: [], error: e instanceof Error ? e.message : String(e) })
            )
          )
        })
      )
      // Ids picked by name: what a read tool lists. A tool that may change something is refused.
      .handle("options", ({ params, payload }) =>
        Effect.gen(function* () {
          const server = yield* found(store.mcpServer(params.id))
          if (!server.enabled) return yield* new HttpApiError.BadRequest()
          const connectors = hub.as((yield* Actor).id)
          const tool = (yield* Effect.tryPromise(() => connectors.tools(server)).pipe(Effect.mapError(() => new HttpApiError.BadRequest()))).find((t) => t.name === payload.tool)
          if (tool?.cls !== "read") return yield* new HttpApiError.BadRequest()
          const res = yield* Effect.tryPromise(() => connectors.call(server, tool.name, { ...payload.args })).pipe(Effect.mapError(() => new HttpApiError.BadRequest()))
          return res.isError ? [] : optionsOf(resultText(res)).slice(0, 500)
        })
      )
  })
)
