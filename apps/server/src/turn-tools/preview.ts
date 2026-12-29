// zorel_preview (preview.ts): the project's dev server on a free port, in a shell of the chat, its page in the chat's
// browser. It runs outside the agent's sandbox: startsAlone says when it needs no approval; else the person approves the exact command.
import { Effect } from "effect"
import { PREVIEW_TOOL, previewUrl, startsAlone } from "#server/workspace/preview"
import { textResult } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

const previewCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, perms, browserProfile, step, finish, onWrite }: TurnToolCtx, args: Record<string, unknown>) {
  const { browsers, planPreview, runningPreview, launchPreview, askApproval, turnAccess, nameOf } = rt
  const plan = yield* planPreview(chat, args, agent?.id)
  if (typeof plan === "string") return textResult(plan, true)
  const show = Effect.fnUntraced(function* (at: number) {
    const url = previewUrl(at, args.path)
    const opened = yield* browsers.newTab(chat.id, url, browserProfile).pipe(
      Effect.tap((tab) => (browsers.held(chat.id) ? Effect.void : browsers.select(chat.id, tab))), // a person holding it keeps their tab
      Effect.isSuccess // no browser on this computer: the URL still works in the person's own
    )
    const look = opened ? ` It's open in this chat's Browser panel${perms.browser ? "; read it with your browser tools" : ""}.` : ""
    return textResult(`Running at ${url} (port ${at}).${look} Its output is in the Terminal panel, tab "${plan.label}".`)
  })
  const known = runningPreview(plan)
  if (known) return yield* show(known)
  const s = yield* step(`Preview ${plan.label}`, PREVIEW_TOOL.name)
  const alwaysKey = plan.key.slice(plan.key.indexOf("|") + 1)
  // "Always" for this command, chosen on an earlier card, holds from then on.
  const role = rt.people.role?.(yield* rt.personOfTurn(chat.id, row))
  if (!startsAlone(turnAccess(agent, row), { inProject: chat.projectId !== null, role, runs: plan.runs, dir: plan.dir }) && !perms.always.includes(alwaysKey)) {
    const card = { kind: "tool" as const, tool: PREVIEW_TOOL.name, summary: `${nameOf(agent)} wants to run the dev server: ${plan.line}`, args: plan.line, cwd: plan.dir, params: { line: plan.line, dir: plan.dir }, about: { what: "zorel", tool: "preview" } as const }
    const outcome = yield* askApproval(chat, row, agent, s, card, alwaysKey)
    if (outcome === "denied" || outcome === "expired") {
      yield* finish(s, "refused")
      return textResult("The user declined to run it. Ask them to start the server, or go on without the preview.", true)
    }
  }
  onWrite()
  const r = yield* launchPreview(chat, plan)
  if ("error" in r) {
    yield* finish(s, "error", r.tail.split("\n").at(-1) || r.error)
    return textResult(r.tail ? `${r.error}. Its last output:\n${r.tail}` : `${r.error}; ask the user to close one in the Terminal panel.`, true)
  }
  yield* finish(s, "ok", previewUrl(r.port, args.path))
  return yield* show(r.port)
})

export const preview: TurnToolModule = { defs: [PREVIEW_TOOL], handle: (ctx, _name, args) => previewCall(ctx, args) }
