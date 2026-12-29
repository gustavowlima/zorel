// zorel_ask_user (a question card; the answer comes back as the tool's result) and zorel_pass (nothing to add).
import { Effect } from "effect"
import { STEP_RESULT_CHARS } from "../runtime/policy"
import { ASK_TOOL, PASS_TOOL, TASK_TOOL } from "#server/agents/team"
import { textResult } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

const askCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, step, finish, keep }: TurnToolCtx, args: Record<string, unknown>) {
  const { waitFor, askAsker } = rt
  const question = typeof args.question === "string" ? args.question.trim().slice(0, 1000) : ""
  if (!question) return textResult("question: what you need to know, in one short question.", true)
  const options = (Array.isArray(args.options) ? args.options : []).flatMap((o) => (typeof o === "string" && o.trim() ? [o.trim().slice(0, 100)] : [])).slice(0, 6)
  // On a task another agent gave, it goes to that agent first (spec 055): this turn ends, and the answer starts the next.
  const asker = yield* askAsker(chat, row, agent, question, options)
  if (asker) {
    yield* finish(yield* step(`Question for ${asker.name}`, TASK_TOOL.name, question), "ok")
    return textResult(`Asked ${asker.id === agent?.id ? "yourself, in the chat that gave you this task" : `${asker.name}, who gave you this task`}. End your turn now, without a result: the answer arrives here as a message, and you go on then.`)
  }
  const s = yield* step(question, ASK_TOOL.name)
  const { outcome, reason: answer } = yield* waitFor(chat, row, agent, s, { kind: "question", tool: ASK_TOOL.name, summary: question, args: JSON.stringify({ options }), cwd: null }, null, "answer")
  // The question and its answer stay on the reply: the chat shows them as part of the conversation, also after a reload.
  const kept = (status: "ok" | "refused", result: string) => keep({ tool: ASK_TOOL.name, args: JSON.stringify({ options }), status, result, title: question })
  if (outcome !== "approved" || !answer) {
    // A skipped and an expired question are both kept as refused with no result: the chat says "Skipped" for either.
    kept("refused", "")
    yield* finish(s, "refused")
    return textResult(outcome === "expired" ? "No answer in 30 minutes. Go on with your best judgment and say what you assumed." : "The user chose not to answer. Go on with your best judgment and say what you assumed.")
  }
  // One rule for the live step and the kept one, so the card does not grow when the turn ends: the same text, cut at the same size.
  const shown = answer.slice(0, STEP_RESULT_CHARS)
  kept("ok", shown)
  yield* finish(s, "ok", shown, STEP_RESULT_CHARS)
  return textResult(`The user answered: ${answer}`)
})

const passCall = Effect.fnUntraced(function* ({ keep, step, finish }: TurnToolCtx, args: Record<string, unknown>) {
  keep({ tool: PASS_TOOL.name, args: "", status: "ok", result: "" }) // on the reply's steps: the next turns read the pass
  yield* finish(yield* step("Nothing to add", PASS_TOOL.name, typeof args.reason === "string" ? args.reason.slice(0, 200) : ""), "ok")
  return textResult("Passed: end your turn now without writing anything.")
})

export const ask: TurnToolModule = {
  defs: [ASK_TOOL, PASS_TOOL],
  handle: (ctx, name, args) => (name === ASK_TOOL.name ? askCall(ctx, args) : passCall(ctx, args))
}
