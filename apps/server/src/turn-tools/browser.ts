// The chat's browser: Zorel's own tools. Reading never asks; acting asks when the agent's access is "ask", like any
// tool that writes.
import { Effect } from "effect"
import { projectFor } from "../chat.ts"
import { actionNames, BROWSER_TOOLS, type BrowserToolName, runBrowserTool } from "../browser-tools.ts"
import { cardText, TOO_LARGE } from "../engines/policy.ts"
import { mask } from "../observability.ts"
import { browserRoute } from "../permissions.ts"
import { STEP_RESULT_CHARS } from "../runtime/policy.ts"
import { compact, guarded, resultText, textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"

const browserCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, perms, askFirst, browserProfile, keep, step, finish, onWrite }: TurnToolCtx, name: string, args: Record<string, unknown>) {
  const { store, browsers, workspace, askApproval, nameOf } = rt
  const builtin = BROWSER_TOOLS.find((t) => t.name === name)!
  const shown = JSON.stringify(args).slice(0, 300)
  const stepTitle = builtin.title(args)
  const s = yield* step(stepTitle, name)
  // Listing tabs only reads; opening, switching or closing one acts.
  const writes = builtin.writes || (name === "browser_tabs" && (args.action ?? "list") !== "list")
  const gate = browserRoute(perms, args, writes, askFirst, yield* Effect.promise(() => actionNames(browsers, chat.id, name as BrowserToolName, args, browserProfile)))
  if (gate.approve) {
    const card = cardText(JSON.stringify(args, null, 2))
    if (!card) return textResult(TOO_LARGE, true)
    const outcome = yield* askApproval(chat, row, agent, s, { kind: "tool", tool: name, summary: `${nameOf(agent)} wants to ${stepTitle.toLowerCase()}`, args: card, cwd: null, params: args, about: { what: "zorel", tool: "browser" } }, gate.alwaysKey)
    if (outcome === "denied" || outcome === "expired") {
      keep({ tool: name, args: shown, status: "refused", result: "" })
      yield* finish(s, "refused")
      return textResult("The user declined this action. Don't try it again without asking.", true)
    }
  }
  if (writes) onWrite()
  const root = workspace.cwdOf(chat.id, projectFor(chat, chat.projectId ? (yield* store.project(chat.projectId)) : undefined, agent?.id))
  const r = guarded(
    yield* Effect.tryPromise({ try: () => runBrowserTool(browsers, chat.id, name as BrowserToolName, args, root, browserProfile, agent?.id ?? null), catch: (e) => (e instanceof Error ? e.message.split("\n")[0]! : String(e)) }).pipe(
      // A page may show a saved password back (an echo, its address after a form): the agent reads it masked.
      Effect.match({ onSuccess: (text) => textResult(mask(text)), onFailure: (why) => textResult(mask(why), true) })
    ),
    `the browser (${name})`
  ) // the warning, if any, shows in the step too
  const out = resultText(r)
  keep({ tool: name, args: shown, status: r.isError ? "error" : "ok", result: out.slice(0, STEP_RESULT_CHARS) })
  yield* finish(s, r.isError ? "error" : "ok", out)
  return compact(chat.id, r)
})

export const browser: TurnToolModule = { defs: BROWSER_TOOLS, handle: browserCall }
