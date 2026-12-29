// The connectors' (MCP servers') tools: called by their exposed name, or found and called on demand when there are
// many (zorel_find_tools / zorel_use_tool), and the rest of a shortened result (zorel_read_result).
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import { Effect } from "effect"
import { Actions } from "#server/access/audit"
import { reach } from "#server/connectors/connections"
import { cardText, TOO_LARGE } from "../engines/policy"
import { grantFor, permissionsOf } from "#server/access/permissions"
import { STEP_RESULT_CHARS } from "../runtime/policy"
import { describeFound, FIND_TOOLS_TOOL, findTools, missingRequired, nearNames, wrongTypes, READ_RESULT_TOOL, SCHEMA_CHARS, USE_TOOL_TOOL } from "#server/agents/team"
import { compact, guarded, readResult, resultText, textResult } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

/** What a decline says; the span of a call through `zorel_use_tool` tells it from other errors by this. */
export const DECLINED = "The user declined this action. Don't try it again without asking."
/** What a call says when the access it was routed with is gone by the time it would run (the wait for an OK can take 30 minutes). */
export const NO_LONGER = "This connector is no longer available to you here, so the call was not made."

/** How a call through `zorel_use_tool` ended, for the span (spec 052: measure before changing how tools are found). */
export type UseOutcome = "ok" | "unknown_name" | "bad_args" | "refused" | "error"
export const useOutcome = (r: CallToolResult): Exclude<UseOutcome, "unknown_name" | "bad_args"> => (!r.isError ? "ok" : resultText(r) === DECLINED ? "refused" : "error")

/** What a search found, for the span: how many, none at all, and the best. The words searched for are never recorded. */
export const findAttributes = (found: ReadonlyArray<{ name: string }>) => ({ results: found.length, empty: found.length === 0, top: found[0]?.name ?? "" })

// A connector's tool by its exposed name; any name nothing else answers ends here ("Tool not allowed").
export const routeCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, person, routes, connectors, keep, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { store, askApproval, nameOf, audit } = rt
  const route = routes.get(name)
  const routed = route && (yield* store.mcpServerOf(route.server, person))
  if (!route || !routed) return textResult(`Tool not allowed: ${name}`, true)
  const shown = JSON.stringify(args).slice(0, 300)
  const s = yield* step(name, name)
  if (route.approve) {
    const card = cardText(JSON.stringify(args, null, 2))
    if (!card) return textResult(TOO_LARGE, true)
    const outcome = yield* askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary: route.channel ? `${nameOf(agent)} wants to use ${name} from your own connectors; the answer shows in this channel` : `${nameOf(agent)} wants to use ${name}`, args: card, cwd: null, params: args, scope: `${route.server}:${person}`, about: { what: "connector", connector: route.name, tool: route.tool } }, agent ? route.alwaysKey : null)
    if (outcome === "denied" || outcome === "expired") {
      keep({ tool: name, args: shown, status: "refused", result: "" })
      yield* finish(s, "refused")
      return textResult(DECLINED, true)
    }
  }
  // Access is asked again now, not when the turn opened: the connector, the agent's grant or the channel may have changed
  // while this waited (spec 052 review). The server is read again too, so the call uses what is stored now.
  const server = yield* store.mcpServerOf(route.server, person)
  const freshAgent = agent ? yield* store.agent(agent.id) : undefined
  const freshChat = yield* store.chat(chat.id)
  const grant = server && grantFor(permissionsOf(freshAgent ?? agent), server)
  const open = !!server && server.enabled && !(agent && !freshAgent) && !!freshChat && reach(server, freshChat, row.personId !== null) !== "hidden" && grant !== "none" && (!route.writes || grant === "write")
  if (!server || !open) {
    keep({ tool: name, args: shown, status: "refused", result: "" })
    yield* finish(s, "error", NO_LONGER)
    return textResult(NO_LONGER, true)
  }
  if (route.writes) onWrite() // even a failed call may have changed something
  const r = yield* connectors.call(server, route.tool, args).pipe(
    Effect.catch((e) => Effect.succeed(textResult(e.message, true))),
    Effect.withSpan("tool.call", { attributes: { tool: name, server: server.name, turnId: row.id } })
  )
  // Who used which connection: a call that may change something leaves a line (reads stay in the turn's steps).
  if (route.writes) yield* audit.record(Actions.mcpUsed, { target: server, ...(agent && { actor: { type: "agent" as const, id: agent.id } }), after: { tool: route.tool, chatId: chat.id, turnId: row.id, personId: person }, outcome: r.isError ? ("failure" as const) : ("success" as const) })
  const shownResult = guarded(r, `${route.name} (${route.tool})`) // the warning, if any, shows in the step too
  const out = resultText(shownResult)
  keep({ tool: name, args: shown, status: r.isError ? "error" : "ok", result: out.slice(0, STEP_RESULT_CHARS) })
  yield* finish(s, r.isError ? "error" : "ok", out)
  return compact(chat.id, shownResult)
})

const findCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, name: string, args: Record<string, unknown>) {
  if (!ctx.deferred) return yield* routeCall(ctx, name, args)
  const found = findTools(ctx.mcpDefs, typeof args.query === "string" ? args.query : "")
  yield* Effect.annotateCurrentSpan(findAttributes(found))
  return textResult(found.length ? describeFound(found) : "No tool matches. Try other words (the service's name, or the action).")
})

const useCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, name: string, args: Record<string, unknown>) {
  if (!ctx.deferred) return yield* routeCall(ctx, name, args)
  const inner = typeof args.name === "string" ? args.name : ""
  if (!ctx.routes.has(inner)) {
    yield* Effect.annotateCurrentSpan({ outcome: "unknown_name" satisfies UseOutcome })
    // A near name is given exactly: a wrong guess costs one trip, not a search and another call.
    const near = nearNames(inner, ctx.routes.keys())
    const hint = near.length === 1 ? `The exact name is ${near[0]}.` : near.length > 1 ? `Close names: ${near.join(", ")}.` : "Find it with zorel_find_tools first."
    return textResult(`No tool "${inner}". ${hint}`, true)
  }
  const inputs = args.arguments && typeof args.arguments === "object" && !Array.isArray(args.arguments) ? (args.arguments as Record<string, unknown>) : {}
  // What the call left out is said before anything asks for approval or reaches the service.
  const def = ctx.mcpDefs.find((d) => d.name === inner)
  const missing = def ? missingRequired(def.inputSchema, inputs) : []
  const wrong = def ? wrongTypes(def.inputSchema, inputs) : []
  if (def && (missing.length > 0 || wrong.length > 0)) {
    yield* Effect.annotateCurrentSpan({ tool: inner, outcome: "bad_args" satisfies UseOutcome })
    const said = [...(missing.length ? [`Missing required argument${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`] : []), ...(wrong.length ? [`Wrong type: ${wrong.join(", ")}`] : [])].join(". ")
    return textResult(`${said}. Arguments of ${inner}: ${JSON.stringify(def.inputSchema ?? {}).slice(0, SCHEMA_CHARS)}`, true)
  }
  const result = yield* ctx.call(inner, inputs) // the same path: routes, approvals, outside-text warning, large results
  yield* Effect.annotateCurrentSpan({ tool: inner, outcome: useOutcome(result) })
  return result
})

export const connectors: TurnToolModule = {
  defs: [FIND_TOOLS_TOOL, USE_TOOL_TOOL],
  handle: (ctx, name, args) => (name === FIND_TOOLS_TOOL.name ? findCall(ctx, name, args).pipe(Effect.withSpan("tool.find")) : useCall(ctx, name, args).pipe(Effect.withSpan("tool.use")))
}
export const readResults: TurnToolModule = { defs: [READ_RESULT_TOOL], handle: (ctx, _name, args) => Effect.sync(() => readResult(ctx.chat.id, args)) }
