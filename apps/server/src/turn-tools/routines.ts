// zorel_routines: list freely; create or cancel only on the person's OK (an approval card with the routine).
import { Effect } from "effect"
import { Actor } from "../access"
import { createRoutineFor, nextRun } from "../schedule"
import { createReminder } from "../reminders"
import { profileOf } from "../time-profile"
import { effectiveAccess, findAgent, narrower, proposalText, ROUTINES_TOOL, visibleTo } from "../team"
import { crewIds } from "../route-helpers"
import { textResult } from "../tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

const routinesCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, step, finish, onWrite, person }: TurnToolCtx, args: Record<string, unknown>) {
  const { store, askApproval, turnAccess, nameOf } = rt
  const all = visibleTo(yield* store.agents(), [...chat.agentIds, ...(yield* crewIds(store, chat.projectId))])
  const mine = (yield* store.routines()).filter((r) => all.some((a) => a.id === r.agentId))
  const who = (id: string) => all.find((a) => a.id === id)?.name ?? "?"
  if (args.action === "list")
    return textResult(
      JSON.stringify(mine.map((r) => ({ id: r.id, name: r.name, agent: who(r.agentId), cron: r.cron, enabled: r.enabled, nextRunAt: r.nextRunAt && new Date(r.nextRunAt).toISOString(), webhook: !!r.token })), null, 2)
    )
  const ask = Effect.fnUntraced(function* (title: string, fields: Record<string, unknown>, action: "create" | "remove") {
    const s = yield* step(title, ROUTINES_TOOL.name)
    const outcome = (yield* askApproval(chat, row, agent, s, { kind: "tool", tool: ROUTINES_TOOL.name, summary: title, args: proposalText(fields), cwd: null, params: fields, about: { what: "routine", action } })) // prompt ≤ 8000: fits the card
    const ok = outcome === "approved" || outcome === "always"
    yield* finish(s, ok ? "ok" : "refused")
    return ok
  })
  if (args.action === "cancel") {
    const r = mine.find((x) => x.id === args.routine)
    if (!r) return textResult("No such routine here. Call with action 'list'.", true)
    if (!(yield* ask(`${nameOf(agent)} proposes removing the routine ${r.name}`, { name: r.name, agent: who(r.agentId), cron: r.cron }, "remove"))) return textResult("The user declined.", true)
    onWrite()
    yield* store.removeRoutine(r.id)
    return textResult(`Removed the routine ${r.name}.`)
  }
  if (args.action === "remind") {
    // A reminder runs no model: any teammate of the person can hold it, and with none (a home that only has Zorel) Zorel does.
    const holder = agent && !agent.builtin ? agent : all.find((a) => !a.builtin) ?? (yield* store.agents()).find((a) => !a.builtin && !a.archivedAt) ?? agent
    if (!holder) return textResult("There is no agent to hold the reminder here.", true)
    const text = typeof args.text === "string" ? args.text.trim().slice(0, 500) : ""
    const date = typeof args.date === "string" ? args.date.trim() : ""
    const time = typeof args.time === "string" ? args.time.trim() : ""
    const zone = (yield* profileOf(store)).zone
    // Checked before the card, so the person is never asked to approve what can't be made.
    const made = yield* Effect.result(createReminder(store, holder, { text, date, time }, zone, true))
    if (made._tag === "Failure") return textResult(made.failure.message, true)
    if (!(yield* ask(`${nameOf(agent)} proposes a reminder for ${date} ${time}`, { reminder: text, date, time }, "create"))) return textResult("The user declined. Don't propose it again unless they ask.", true)
    onWrite()
    const r = yield* createReminder(store, holder, { text, date, time }, zone).pipe(Effect.provideService(Actor, { id: person, role: "member" }), Effect.orDie)
    return textResult(`Reminder set for ${new Date(r.at).toISOString()} (id ${r.id}). It asks the user then; no agent runs.`)
  }
  if (args.action !== "create") return textResult("action must be list, create, cancel or remind.", true)
  // A teammate runs it (all: visibleTo); Zorel never runs a routine, so from Zorel the agent must be named.
  const target = args.agent ? findAgent(all, args.agent) : agent?.builtin ? undefined : agent
  const name = typeof args.name === "string" ? args.name.trim().slice(0, 80) : ""
  const prompt = typeof args.prompt === "string" ? args.prompt.trim().slice(0, 8000) : ""
  const cron = typeof args.cron === "string" && args.cron.trim() ? args.cron.trim() : null
  if (!target) return textResult("Name the agent that runs it (agent: id or @handle).", true)
  if (!name || !prompt) return textResult("name and prompt are required.", true)
  const next = cron ? nextRun(cron) : { at: null }
  if ("error" in next) return textResult(`Not a cron pattern: ${next.error}`, true)
  const fields = { name, agent: target.name, prompt, cron, firstRun: next.at && new Date(next.at).toLocaleString() }
  // A routine's chat has no level of its own: it runs at the target's. Wider than the proposer's, the card says so.
  const wider = target.id !== agent?.id && narrower(effectiveAccess(target), turnAccess(agent, row)) !== effectiveAccess(target)
  const title = `${nameOf(agent)} proposes a routine: ${name}${wider ? ` (run by ${target.name}, with more access than ${nameOf(agent)})` : ""}`
  if (!(yield* ask(title, fields, "create"))) return textResult("The user declined. Don't propose it again unless they ask.", true)
  onWrite()
  // A turn has no request: the routine's chat is the person's whose message started it.
  const r = yield* createRoutineFor(store, target, { name, prompt, cron, webhook: false }).pipe(Effect.provideService(Actor, { id: person, role: "member" }), Effect.orDie)
  return textResult(`Created the routine ${r.name} (id ${r.id}); it runs in its own chat${r.nextRunAt ? `, first at ${new Date(r.nextRunAt).toISOString()}` : ""}.`)
})

export const routines: TurnToolModule = { defs: [ROUTINES_TOOL], handle: (ctx, _name, args) => routinesCall(ctx, args) }
