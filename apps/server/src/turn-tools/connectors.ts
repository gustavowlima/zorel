// The connectors' (MCP servers') tools: called by their exposed name, or found and called on demand when there are
// many (zorel_find_tools / zorel_use_tool), and the rest of a shortened result (zorel_read_result).
import { Effect } from "effect"
import { cardText, TOO_LARGE } from "../engines/policy.ts"
import { STEP_RESULT_CHARS } from "../runtime/policy.ts"
import { FIND_TOOLS_TOOL, findTools, READ_RESULT_TOOL, USE_TOOL_TOOL } from "../team.ts"
import { compact, guarded, readResult, resultText, textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"

// A connector's tool by its exposed name; any name nothing else answers ends here ("Tool not allowed").
export const routeCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, routes, connectors, keep, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { store, askApproval, nameOf } = rt
  const route = routes.get(name)
  const server = route && (yield* store.mcpServer(route.server))
  if (!route || !server) return textResult(`Tool not allowed: ${name}`, true)
  const shown = JSON.stringify(args).slice(0, 300)
  const s = yield* step(name, name)
  if (route.approve) {
    const card = cardText(JSON.stringify(args, null, 2))
    if (!card) return textResult(TOO_LARGE, true)
    const outcome = yield* askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary: `${nameOf(agent)} wants to use ${name}`, args: card, cwd: null, params: args, about: { what: "connector", connector: server.name, tool: route.tool } }, agent ? route.alwaysKey : null)
    if (outcome === "denied" || outcome === "expired") {
      keep({ tool: name, args: shown, status: "refused", result: "" })
      yield* finish(s, "refused")
      return textResult("The user declined this action. Don't try it again without asking.", true)
    }
  }
  if (route.writes) onWrite() // even a failed call may have changed something
  const r = yield* Effect.tryPromise({ try: () => connectors.call(server, route.tool, args), catch: (e) => String(e instanceof Error ? e.message : e) }).pipe(
    Effect.catch((why) => Effect.succeed(textResult(why, true))),
    Effect.withSpan("tool.call", { attributes: { tool: name, server: server.name, turnId: row.id } })
  )
  const shownResult = guarded(r, `${server.name} (${route.tool})`) // the warning, if any, shows in the step too
  const out = resultText(shownResult)
  keep({ tool: name, args: shown, status: r.isError ? "error" : "ok", result: out.slice(0, STEP_RESULT_CHARS) })
  yield* finish(s, r.isError ? "error" : "ok", out)
  return compact(chat.id, shownResult)
})

const findCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, name: string, args: Record<string, unknown>) {
  if (!ctx.deferred) return yield* routeCall(ctx, name, args)
  const found = findTools(ctx.mcpDefs, typeof args.query === "string" ? args.query : "")
  return textResult(found.length ? found.map((t) => `- ${t.name}: ${t.description ?? ""}\n  arguments: ${JSON.stringify(t.inputSchema)}`).join("\n") : "No tool matches. Try other words (the service's name, or the action).")
})

const useCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, name: string, args: Record<string, unknown>) {
  if (!ctx.deferred) return yield* routeCall(ctx, name, args)
  const inner = typeof args.name === "string" ? args.name : ""
  if (!ctx.routes.has(inner)) return textResult(`No tool "${inner}". Find it with zorel_find_tools first.`, true)
  const inputs = args.arguments && typeof args.arguments === "object" && !Array.isArray(args.arguments) ? (args.arguments as Record<string, unknown>) : {}
  return yield* ctx.call(inner, inputs) // the same path: routes, approvals, outside-text warning, large results
})

export const connectors: TurnToolModule = {
  defs: [FIND_TOOLS_TOOL, USE_TOOL_TOOL],
  handle: (ctx, name, args) => (name === FIND_TOOLS_TOOL.name ? findCall(ctx, name, args) : useCall(ctx, name, args))
}
export const readResults: TurnToolModule = { defs: [READ_RESULT_TOOL], handle: (ctx, _name, args) => Effect.sync(() => readResult(ctx.chat.id, args)) }
