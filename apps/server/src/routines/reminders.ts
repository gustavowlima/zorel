// A reminder: a routine that asks the person once, at a set time, and runs no model. Its flow is a trigger (once) and an
// "Ask me" step, so the card appears in the app (and on Telegram when paired) and they answer yes when it is done.
import type { Agent, FlowGraph } from "@zorel/contracts"
import { Effect } from "effect"
import type { Repository } from "#server/db"
import { nextScheduled } from "./routine-runs"
import { createRoutineFor } from "./schedule"

export class ReminderInvalid extends Error {}

const at = { x: 0, y: 0 }
const graphOf = (text: string, date: string, time: string): FlowGraph => ({
  nodes: [
    { id: "t", kind: "trigger", ...at, config: { on: "once", date, time } },
    { id: "ask", kind: "approval", ...at, config: { summary: text.slice(0, 500), expiresMinutes: 1440 } },
    { id: "end", kind: "end", ...at, config: {} }
  ],
  edges: [{ id: "e1", from: "t", to: "ask" }, { id: "e2", from: "ask", to: "end", branch: "yes" }, { id: "e3", from: "ask", to: "end", branch: "no" }]
})

// Needs the acting person (Actor) in context, like createRoutineFor.
export const createReminder = (store: Repository, agent: Agent, input: { text: string; date: string; time: string }, zone: string, dryRun = false) =>
  Effect.gen(function* () {
    const text = input.text.replace(/\s+/g, " ").trim().slice(0, 500)
    if (!text) return yield* Effect.fail(new ReminderInvalid("text is required."))
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time)) return yield* Effect.fail(new ReminderInvalid("date is YYYY-MM-DD and time is HH:MM."))
    const schedule = { kind: "once" as const, date: input.date, time: input.time }
    const nextRunAt = nextScheduled(schedule, zone, Date.now())
    if (nextRunAt === null) return yield* Effect.fail(new ReminderInvalid("That time has already passed."))
    if (dryRun) return { id: "", at: nextRunAt }
    const routine = yield* createRoutineFor(store, agent, { name: `Lembrete: ${text.slice(0, 60)}`, prompt: `Reminder: ${text}`, cron: null, webhook: false }, zone).pipe(Effect.orDie)
    yield* store.addVersion(routine.id, graphOf(text, input.date, input.time))
    yield* store.updateRoutine(routine.id, { schedule, nextRunAt })
    return { id: routine.id, at: nextRunAt }
  })
