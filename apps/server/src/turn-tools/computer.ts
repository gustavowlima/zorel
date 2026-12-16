// The agent's own Linux computer (spec 009: tools that run there, never on this machine) and the person's computer
// apps given to it (spec 008).
import { Effect } from "effect"
import { projectFor } from "../chat.ts"
import { checkFolder, COMPUTER_TOOL_NAMES, WRITING_COMPUTER_TOOLS } from "../computer.ts"
import { CHANGING_DESKTOP_TOOLS, DESKTOP_TOOL_NAMES } from "../desktop-apps.ts"
import { STEP_RESULT_CHARS } from "../runtime/policy.ts"
import { compact, guarded, resultText } from "../tools.ts"
import { routeCall } from "./connectors.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"

const computerCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { rt, chat, agent, perms, askFirst, keep, step, finish, onWrite } = ctx
  if (perms.computer !== "container") return yield* routeCall(ctx, name, args) // no computer of its own
  const { store, dataDir, computers } = rt
  const s = yield* step(name === "computer_run" ? String(args.command ?? "").slice(0, 120) : `${name.replace("computer_", "")} ${String(args.path ?? "")}`.trim(), name)
  // The chat's project folder is lent when it may be (inside home, not hidden, not Zorel's): read-only at "ask".
  const project = projectFor(chat, chat.projectId ? (yield* store.project(chat.projectId)) : undefined, agent?.id)
  // The folders it may reach: the chat's project folder, and the ones the person lent it on its page (each
  // checked again: a folder can change since it was lent), read-only at "ask".
  const lents = [...new Set([...(project?.path ? [project.path] : []), ...(perms.lent ?? [])])].filter((p) => !checkFolder(p, { dataDir })).map((path) => ({ path, readOnly: askFirst }))
  if (WRITING_COMPUTER_TOOLS.has(name)) onWrite()
  const r = guarded(yield* computers.call({ agentId: agent?.id ?? "none", projectId: chat.projectId, lents }, name, args), "your computer")
  const out = resultText(r)
  keep({ tool: name, args: JSON.stringify(args).slice(0, 300), status: r.isError ? "error" : "ok", result: out.slice(0, STEP_RESULT_CHARS) })
  yield* finish(s, r.isError ? "error" : "ok", out)
  return compact(chat.id, r)
})

const desktopCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, apps, askFirst, keep, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { desktop, askApproval, nameOf } = rt
  const s = yield* step(`${name.replace("desktop_", "")} ${typeof args.app === "string" ? args.app : ""}`.trim(), name)
  const ask = async (summary: string) => { // the apps' own code asks in promises (desktop-apps.ts)
    const outcome = await rt.run(askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary: `${nameOf(agent)} wants to ${summary}`, args: JSON.stringify(args, null, 2).slice(0, 4000), cwd: null, params: args, about: { what: "zorel", tool: "desktop" } }))
    return outcome === "approved" || outcome === "always"
  }
  if (CHANGING_DESKTOP_TOOLS.has(name)) onWrite()
  const r = guarded(yield* Effect.promise(() => desktop.call({ key: `${chat.id}:${agent?.id ?? "-"}`, apps, ask, askAll: askFirst }, name, args)), `the app ${typeof args.app === "string" ? args.app : ""}`)
  const out = resultText(r)
  keep({ tool: name, args: JSON.stringify(args).slice(0, 300), status: r.isError ? "error" : "ok", result: out.slice(0, STEP_RESULT_CHARS) })
  yield* finish(s, r.isError ? "error" : "ok", out)
  return compact(chat.id, r)
})

export const computer: TurnToolModule = { defs: [...COMPUTER_TOOL_NAMES].map((name) => ({ name })), handle: computerCall }
export const desktopApps: TurnToolModule = { defs: DESKTOP_TOOL_NAMES.map((name) => ({ name })), handle: desktopCall }
