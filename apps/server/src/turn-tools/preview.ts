// zorel_preview (preview.ts): the project's dev server on a free port, in a shell of the chat, its page in the chat's
// browser. It runs outside the agent's sandbox, so below full access the person approves the exact command.
import { PREVIEW_TOOL, previewUrl } from "../preview.ts"
import { textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"

const previewCall = async ({ rt, chat, row, agent, perms, browserProfile, step, finish, onWrite }: TurnToolCtx, args: Record<string, unknown>) => {
  const { run, browsers, planPreview, runningPreview, launchPreview, askApproval, turnAccess, nameOf } = rt
  const plan = await planPreview(chat, args, agent?.id)
  if (typeof plan === "string") return textResult(plan, true)
  const show = async (at: number) => {
    const url = previewUrl(at, args.path)
    const opened = await browsers
      .newTab(chat.id, url, browserProfile)
      .then((tab) => (browsers.held(chat.id) ? true : browsers.select(chat.id, tab).then(() => true))) // a person holding it keeps their tab
      .catch(() => false) // no browser on this computer: the URL still works in the person's own
    const look = opened ? ` It's open in this chat's Browser panel${perms.browser ? "; read it with your browser tools" : ""}.` : ""
    return textResult(`Running at ${url} (port ${at}).${look} Its output is in the Terminal panel, tab "${plan.label}".`)
  }
  const known = runningPreview(plan)
  if (known) return show(known)
  const s = await step(`Preview ${plan.label}`, PREVIEW_TOOL.name)
  const alwaysKey = plan.key.slice(plan.key.indexOf("|") + 1)
  // "Always" for this command, chosen on an earlier card, holds from then on.
  if (turnAccess(agent, row) !== "full" && !perms.always.includes(alwaysKey)) {
    const card = { kind: "tool" as const, tool: PREVIEW_TOOL.name, summary: `${nameOf(agent)} wants to run the dev server: ${plan.line}`, args: plan.line, cwd: plan.dir, params: { line: plan.line, dir: plan.dir }, about: { what: "zorel", tool: "preview" } as const }
    const outcome = await run(askApproval(chat, row, agent, s, card, alwaysKey))
    if (outcome === "denied" || outcome === "expired") {
      await finish(s, "refused")
      return textResult("The user declined to run it. Ask them to start the server, or go on without the preview.", true)
    }
  }
  onWrite()
  const r = await launchPreview(chat, plan)
  if ("error" in r) {
    await finish(s, "error", r.tail.split("\n").at(-1) || r.error)
    return textResult(r.tail ? `${r.error}. Its last output:\n${r.tail}` : `${r.error}; ask the user to close one in the Terminal panel.`, true)
  }
  await finish(s, "ok", previewUrl(r.port, args.path))
  return show(r.port)
}

export const preview: TurnToolModule = { defs: [PREVIEW_TOOL], handle: (ctx, _name, args) => previewCall(ctx, args) }
