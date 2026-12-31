import { accountOf, forgetsTokens, isSignedIn, startSignIn } from "#server/connectors/oauth"
import { AdminsOnly, Api, type McpServer, type ToolInfo } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { Store } from "../db"
import { forgetConnector, forgetKeys, forgetSignIns, mcpEnv, hasOwnEnv, mcpEnvName, mergeMcpEnv, Secrets } from "../secrets"
import { Actor } from "#server/access/access"
import { Actions, Audit, changed } from "#server/access/audit"
import { Runtime } from "../runtime"
import { optionsOf, toolState } from "#server/routines/flows"
import { permissionsOf } from "#server/access/permissions"
import { resultText, Tools } from "#server/connectors/tools"
import { notFound, projectOk } from "./route-helpers"
import { Connections, mayRun } from "#server/connectors/connections"
import { decidable } from "#server/access/visibility"
import { found } from "./shared"

// Where a connector's keys go: its address, or the program with its arguments (one of them may be an address).
const destination = (s: Pick<McpServer, "url" | "command" | "args">) => JSON.stringify(s.url ? [s.url] : [s.command, ...s.args])
// The audit log's view of it: a token may be anywhere in the address or the arguments, so only the host and how many there are.
const addressOf = (url: string) => (URL.canParse(url) ? `${new URL(url).protocol}//${new URL(url).host}/…` : url && "…")
const recorded = (before: McpServer, after: McpServer, keys: ReadonlyArray<string>) => {
  const { before: b, after: a } = changed(before, after, keys)
  const hide = (field: "url" | "args", show: (s: McpServer) => string) => {
    if (!(field in a)) return
    b[field] = show(before)
    a[field] = show(after) === b[field] ? `${show(after)} (changed)` : show(after)
  }
  hide("url", (s) => addressOf(s.url))
  hide("args", (s) => String(s.args.length))
  return { before: b, after: a }
}

export const ToolsGroup = HttpApiBuilder.group(Api, "tools", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const secrets = yield* Secrets
    const { hub } = yield* Tools
    const runtime = yield* Runtime
    const audit = yield* Audit
    const connections = yield* Connections
    return h
      .handle("list", () => connections.list)
      .handle("create", ({ payload: { env, personal, ...input } }) =>
        Effect.gen(function* () {
          const ownerId = yield* connections.ownerFor(personal ?? false) // the team's is an admin's; a member's own is theirs alone
          if (!mayRun(input.url, (yield* Actor).role)) return yield* new AdminsOnly()
          if (!(yield* projectOk(store, input.projectId))) return yield* notFound()
          if (input.auth === "oauth" && !input.url) return yield* new HttpApiError.BadRequest()
          const server = yield* store.createMcpServer({ ...input, ownerId, auth: input.auth ?? "none", envKeys: Object.keys(env) })
          const me = (yield* Actor).id // the creator's own connection; the others connect with theirs
          if (Object.keys(env).length) yield* secrets.set(mcpEnvName(server.id, me), JSON.stringify(env)) // values only in the keychain
          yield* audit.record(Actions.mcpAdded, { target: server, after: { mode: server.mode, envKeys: Object.keys(env) } })
          return server
        })
      )
      .handle("update", ({ params, payload: { env, ...payload } }) =>
        Effect.gen(function* () {
          const before = yield* connections.getManaged(params.id)
          const next = { ...before, name: payload.name ?? before.name, command: payload.command ?? before.command, args: payload.args ?? before.args, url: payload.url ?? before.url, auth: payload.auth ?? before.auth }
          // Checked on the result: the address may come from what's stored, not from this request.
          if (!mayRun(next.url, (yield* Actor).role)) return yield* new AdminsOnly()
          if (next.auth === "oauth" && !next.url) return yield* new HttpApiError.BadRequest()
          const me = (yield* Actor).id
          // Keys belong to where they were given for: elsewhere, everyone's go, and only what this request brings is kept.
          const moved = destination(before) !== destination(next)
          const merged = env && mergeMcpEnv(moved ? {} : mcpEnv(secrets, params.id, me), env) // "" keeps the stored value (see mergeMcpEnv)
          if (moved) yield* forgetKeys(secrets, params.id)
          if (forgetsTokens(before, next)) yield* forgetSignIns(secrets, params.id)
          if (merged) yield* secrets.set(mcpEnvName(params.id, me), Object.keys(merged).length ? JSON.stringify(merged) : "")
          const after = yield* found(store.updateMcpServer(params.id, { ...payload, ...(env && merged && { envKeys: Object.keys(moved ? env : merged) }) }))
          yield* hub.close(params.id) // the open client still uses the old address, command or credentials; once the new ones are stored, so a turn can't connect with the old in between
          yield* audit.record(Actions.mcpUpdated, { target: after, ...recorded(before, after, [...Object.keys(payload), ...(merged ? ["envKeys"] : [])]) })
          return after
        }).pipe(Effect.uninterruptible) // credentials, record and open client change together
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const server = yield* connections.getManaged(params.id)
          yield* forgetConnector(secrets, params.id)
          yield* store.removeMcpServer(params.id)
          yield* hub.close(params.id) // once it's gone, so no turn connects to it again
          yield* audit.record(Actions.mcpRemoved, { target: server })
        }).pipe(Effect.uninterruptible)
      )
      .handle("inspect", ({ params }) =>
        Effect.flatMap(Effect.all([connections.get(params.id), Actor]), ([server, me]) =>
          Effect.match(hub.tools(server, me.id), {
            onSuccess: (tools) => ({ tools: tools.map(({ name, description, cls }): ToolInfo => ({ name, description, cls })), error: null }),
            onFailure: (e) => ({ tools: [], error: e.message })
          })
        )
      )
      // A connector with a key: each person connects with their own (an empty set disconnects them).
      .handle("connect", ({ params, payload: { env } }) =>
        Effect.gen(function* () {
          const server = yield* connections.get(params.id)
          if (server.auth === "oauth") return yield* new HttpApiError.BadRequest()
          const { id: me, role } = yield* Actor
          // A program reads more than its key from these (NODE_OPTIONS runs code): a member gives only the names it was added with.
          if (!mayRun(server.url, role) && Object.keys(env).some((name) => !server.envKeys.includes(name))) return yield* new HttpApiError.BadRequest()
          yield* secrets.set(mcpEnvName(server.id, me), Object.keys(env).length ? JSON.stringify(env) : "")
          yield* hub.close(server.id, me)
        })
      )
      .handle("signIn", ({ params }) =>
        Effect.gen(function* () {
          const server = yield* connections.get(params.id) // a team connector: each person signs in with their own account
          if (server.auth !== "oauth" || !server.url) return yield* new HttpApiError.BadRequest()
          const url = server.url
          const me = (yield* Actor).id // each person signs in with their own account (spec 030)
          const authorizeUrl = yield* startSignIn(secrets, server.id, url, me).pipe(
            Effect.tapError((e) => Effect.logWarning("oauth sign-in failed", server.name, e)),
            Effect.mapError(() => new HttpApiError.BadRequest())
          )
          yield* hub.close(server.id, me)
          return { authorizeUrl }
        })
      )
      // The signed-in person's own accounts (spec 030): which connectors they signed in to, with the account's e-mail.
      .handle("signedIn", () =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          const all = yield* connections.list
          const mine = all.filter((s) => (s.auth === "oauth" ? isSignedIn(secrets, s.id, me) : s.envKeys.length > 0 && hasOwnEnv(secrets, s.id, me)))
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
          const server = yield* connections.get(params.id)
          const agent = yield* found(store.agent(query.agentId))
          const perms = permissionsOf(agent)
          const connectors = hub.as((yield* Actor).id)
          return yield* Effect.match(connectors.tools(server), {
            onSuccess: (tools) => ({ tools: tools.map((t) => ({ name: t.name, description: t.description, cls: t.cls, inputSchema: t.inputSchema, ...(t.outputSchema && { outputSchema: t.outputSchema }), state: toolState(server, connectors.refused(server.id), t, perms) })), error: null }),
            onFailure: (e) => ({ tools: [], error: e.message })
          })
        })
      )
      // Ids picked by name: what a read tool lists. A tool that may change something is refused.
      .handle("options", ({ params, payload }) =>
        Effect.gen(function* () {
          const server = yield* connections.get(params.id)
          if (!server.enabled) return yield* new HttpApiError.BadRequest()
          const connectors = hub.as((yield* Actor).id)
          const tool = (yield* connectors.tools(server).pipe(Effect.mapError(() => new HttpApiError.BadRequest()))).find((t) => t.name === payload.tool)
          if (tool?.cls !== "read") return yield* new HttpApiError.BadRequest()
          const res = yield* connectors.call(server, tool.name, { ...payload.args }).pipe(Effect.mapError(() => new HttpApiError.BadRequest()))
          return res.isError ? [] : optionsOf(resultText(res)).slice(0, 500)
        })
      )
  })
)
