// zorel_ask_user (a question card; the answer comes back as the tool's result) and zorel_pass (nothing to add).
import { ASK_TOOL, PASS_TOOL } from "../team.ts"
import { textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"

const askCall = async ({ rt, chat, row, agent, step, finish }: TurnToolCtx, args: Record<string, unknown>) => {
  const { run, waitFor } = rt
  const question = typeof args.question === "string" ? args.question.trim().slice(0, 1000) : ""
  if (!question) return textResult("question: what you need to know, in one short question.", true)
  const options = (Array.isArray(args.options) ? args.options : []).flatMap((o) => (typeof o === "string" && o.trim() ? [o.trim().slice(0, 100)] : [])).slice(0, 6)
  const s = await step(question, ASK_TOOL.name)
  const { outcome, reason: answer } = await run(waitFor(chat, row, agent, s, { kind: "question", tool: ASK_TOOL.name, summary: question, args: JSON.stringify({ options }), cwd: null }, null, "answer"))
  if (outcome !== "approved" || !answer) {
    await finish(s, "refused")
    return textResult(outcome === "expired" ? "No answer in 30 minutes. Go on with your best judgment and say what you assumed." : "The user chose not to answer. Go on with your best judgment and say what you assumed.")
  }
  await finish(s, "ok", answer)
  return textResult(`The user answered: ${answer}`)
}

const passCall = async ({ keep, step, finish }: TurnToolCtx, args: Record<string, unknown>) => {
  keep({ tool: PASS_TOOL.name, args: "", status: "ok", result: "" }) // on the reply's steps: the next turns read the pass
  await finish(await step("Nothing to add", PASS_TOOL.name, typeof args.reason === "string" ? args.reason.slice(0, 200) : ""), "ok")
  return textResult("Passed: end your turn now without writing anything.")
}

export const ask: TurnToolModule = {
  defs: [ASK_TOOL, PASS_TOOL],
  handle: (ctx, name, args) => (name === ASK_TOOL.name ? askCall(ctx, args) : passCall(ctx, args))
}
