// Spec 030 (D11) + 033: suggestions are event-driven. Sources normalize the person's data into the signals log
// (recordSignal, db.ts); detectors (./detectors, pure rules, no AI) read the signals and make suggestions; the AI only
// works once the person presses Iniciar, with the suggestion's brief as its first message. Only the owner sees them.
import type { AgendaItem } from "@zorel/contracts"
import { Api, ChatNeedsAgentError, DEFAULT_PERMISSIONS } from "@zorel/contracts"
import { Effect, Layer, Schedule } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Actor } from "#server/access/access"
import { Agenda, GOOGLE_CONNECTOR } from "#server/agenda/agenda"
import { tasksChanged } from "#server/lib/changes"
import { type Repository, Store } from "#server/db"
import { meetingEnded } from "./detectors/meeting-ended"
import { meetingSoon } from "./detectors/meeting-soon"
import { type Detector, HOUR, type Meeting } from "./detectors/types"
import { GoogleCalendar } from "#server/agenda/google"
import { notFound, projectOk, validAgents } from "#server/http/route-helpers"
import { Runtime } from "#server/runtime"
import { ZOREL } from "#server/agents/team"
import { profileOf } from "#server/routines/time-profile"

// The person's choice (onboarding, Ajustes › Sugestões; absent until they answer). On: the runner looks for them.
export const settingKey = (me: string) => `suggestions:${me}`
const settingOf = (store: Repository, me: string) => Effect.map(store.preference(settingKey(me)), (v) => ({ enabled: v === undefined ? null : v === "1" }))

export const DETECTORS: ReadonlyArray<Detector> = [meetingSoon, meetingEnded]
const CALENDAR = "google-calendar"
const RETENTION = 30 * 24 * HOUR

// Calendar source: a meeting becomes "event.upcoming" (at its start) before it starts and "event.ended" (at its end)
// after. People are the others (not the account's own e-mail); one the person declined is left out.
export function calendarSignals(items: ReadonlyArray<AgendaItem>, own: string | null, now: number) {
  return items.flatMap((i) => {
    if (i.kind !== "meeting") return []
    const all = i.people ?? []
    if (all.some((p) => p.email === own && p.answer === "declined")) return []
    const people = all.filter((p) => p.email !== own).map((p) => ({ email: p.email, ...(p.name && { name: p.name }) }))
    const payload: Meeting = { title: i.title, start: i.start, end: i.end, ...(i.link && { link: i.link }), people }
    const kind = i.start > now ? "event.upcoming" : i.end <= now ? "event.ended" : undefined
    return kind ? [{ source: CALENDAR, kind, key: i.id, at: kind === "event.upcoming" ? i.start : i.end, payload }] : []
  })
}

type Calendar = { status: (p: string) => { connected: boolean; email: string | null }; meetings: (p: string, from: number, to: number) => Effect.Effect<{ account: { error?: string } | null; items: ReadonlyArray<AgendaItem> }> }

// One pass for one person: read their calendar window into the signals, then run the detectors. Answers whether a
// suggestion was made.
export const scanPerson = (store: Repository, cal: Calendar, personId: string, now: number) =>
  Effect.gen(function* () {
    const status = cal.status(personId)
    if (!status.connected) return false
    const { account, items } = yield* cal.meetings(personId, now - 2 * HOUR, now + 2 * HOUR)
    if (account?.error) return yield* Effect.logWarning("suggestions: calendar read failed", account.error).pipe(Effect.as(false))
    for (const sig of calendarSignals(items, status.email, now)) yield* store.recordSignal({ personId, ...sig })
    const ctx = { now, zone: (yield* profileOf(store)).zone }
    const signals = yield* store.signalsOf(personId, now - 2 * HOUR)
    let fresh = false
    for (const c of DETECTORS.flatMap((d) => d(signals, ctx))) if (yield* store.addSuggestion({ ownerId: personId, connector: GOOGLE_CONNECTOR, ...c })) fresh = true
    return fresh
  })

// Everyone with suggestions on (and Google connected); nobody qualifying = nothing read.
export const scanAll = (store: Repository, cal: Calendar, now: number) =>
  Effect.gen(function* () {
    let fresh = false
    for (const p of yield* store.suggestionsOn()) if (yield* scanPerson(store, cal, p, now).pipe(Effect.catchCause((c) => Effect.logWarning("suggestions scan failed", String(c)).pipe(Effect.as(false))))) fresh = true
    yield* store.pruneSignals(now - RETENTION)
    if (fresh) yield* tasksChanged // the clients read the Hoje list (suggestions ride on "tasks") again
  })

const calendarOf = Effect.map(Effect.all([GoogleCalendar, Agenda]), ([google, agenda]) => ({ status: google.status, meetings: agenda.meetings }) satisfies Calendar)

// Iniciar's first message: the title, then the brief (facts + what to do) or, without one, the detail.
export const startText = (s: { title: string; detail: string; brief: string }) => `${s.title}\n\n${s.brief || s.detail}`.trim()

// Every 10 minutes, in the server's scope.
export const SuggestionRunner = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* Store
    const cal = yield* calendarOf
    yield* Effect.forkScoped(Effect.suspend(() => scanAll(store, cal, Date.now())).pipe(Effect.catchCause((c) => Effect.logWarning("suggestions pass failed", String(c))), Effect.repeat(Schedule.spaced("10 minutes"))))
  })
)

// Suggestions are their owner's alone; anyone else gets "not found".
// Zorel's hidden agent: made the first time it is needed, and kept up to date with its current instructions.
// It reaches every connector of whoever asks (`servers`): it works at "ask", so each write waits on an approval card,
// and a turn only ever sees the connectors of the person it works for.
const zorelAgent = (store: Repository, model: string, servers: ReadonlyArray<{ id: string }>) =>
  Effect.gen(function* () {
    const found = (yield* store.agents()).find((a) => a.builtin === "meetings")
    const before = found?.permissions ?? DEFAULT_PERMISSIONS
    const permissions = { ...before, grants: { ...before.grants, ...Object.fromEntries(servers.map((s) => [s.id, "write" as const])) } }
    if (!found) return yield* store.createAgent({ name: ZOREL.name, title: ZOREL.title, description: ZOREL.description, instructions: ZOREL.instructions, model, access: ZOREL.access, permissions, builtin: "meetings" })
    const current = found.instructions === ZOREL.instructions && servers.every((s) => before.grants[s.id] === "write")
    return current ? found : (yield* store.updateAgent(found.id, { instructions: ZOREL.instructions, description: ZOREL.description, permissions }, "Zorel"))!
  })

export const SuggestionsGroup = HttpApiBuilder.group(Api, "suggestions", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const cal = yield* calendarOf
    return h
      .handle("list", () => Effect.flatMap(Actor, (me) => store.suggestionsOf(me.id)))
      .handle("setting", () => Effect.flatMap(Actor, (me) => settingOf(store, me.id)))
      .handle("setSetting", ({ payload }) =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          yield* store.setPreference(settingKey(me), payload.enabled ? "1" : "0")
          if (payload.enabled) yield* scanPerson(store, cal, me, Date.now()).pipe(Effect.flatMap((f) => (f ? tasksChanged : Effect.void)), Effect.catchCause((c) => Effect.logWarning("suggestions scan failed", String(c))))
          return yield* settingOf(store, me)
        })
      )
      .handle("hide", ({ params }) =>
        Effect.gen(function* () {
          const s = yield* store.suggestion(params.id)
          if (!s || s.ownerId !== (yield* Actor).id) return yield* notFound()
          yield* store.setSuggestion(s.id, { state: "hidden" })
        })
      )
      // Iniciar: a new private channel with the picked agent, a task for it, and the suggestion's brief (the facts and what
      // to do, spec 033) as the first message. The agent works with the person's own connectors as in any chat.
      .handle("start", ({ params, payload }) =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          const s = yield* store.suggestion(params.id)
          const projectId = payload.projectId ?? null
          if (!s || s.ownerId !== me || s.state !== "open" || !(yield* projectOk(store, projectId)) || !(yield* validAgents(store, [payload.agentId], projectId))) return yield* notFound()
          const picked = yield* store.agent(payload.agentId)
          if (!picked) return yield* notFound()
          // What comes out of a meeting is handled by Zorel's own agent, not whichever agent was used last (the picked one lends its model).
          const agent = s.kind === "meeting_items" ? yield* zorelAgent(store, picked.model, yield* store.mcpServersFor(projectId, me)) : picked
          const chat = yield* store.createChat({ projectId, agentIds: [agent.id], model: agent.model, ownerId: me, title: s.title })
          const task = yield* store.createTask({ chatId: chat.id, taskChatId: null, agentId: agent.id, byAgentId: null, title: s.title })
          yield* store.setSuggestion(s.id, { state: "started", taskId: task.id })
          yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: startText(s) }, { personId: me }).pipe(Effect.catch(() => new ChatNeedsAgentError()))
          return { chatId: chat.id, taskId: task.id }
        })
      )
  })
)
