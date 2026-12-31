import { Api, CronInvalid, FlowConflict, FlowInvalid, type FlowGraph, type RoutineDelivery, type RoutineRunIn, type RoutineSchedule, synthesizeFlow, RoutineInvalid, RoutineQueueFull } from "@zorel/contracts"
import { Effect } from "effect"
import { crewOf } from "#server/agents/agent-teams"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { join } from "node:path"
import { DataDir } from "#server/storage/data-dir"
import { Store, type RunRow, type StepRow } from "../db"
import type { Engines } from "../engines"
import type { Secrets } from "../secrets"
import { Actions, Audit } from "#server/access/audit"
import { redact } from "#server/lib/observability"
import type { Runtime } from "../runtime"
import type { RoutineFibers } from "#server/routines/routine-fibers"
import { resolveStep, runRoutine } from "#server/routines/routines"
import { languageKey, profileOf as browserProfile } from "#server/browser/browser"
import { deliveryConnectorsOk, flowOk, testToolStep, testTrigger } from "#server/routines/flows"
import { nextScheduled, plannedRuns, todayOf } from "#server/routines/routine-runs"
import { briefFrom, noteActivity, noteZone, personZone, profileOf } from "#server/routines/time-profile"
import { createRoutineFor, newToken, nextRun } from "#server/routines/schedule"
import type { Tools } from "#server/connectors/tools"
import { notFound, seen, visibleRoutines } from "./route-helpers"
import { Actor } from "#server/access/access"
import type { RoutineRow } from "../db"
import { accountOwner } from "#server/access/visibility"
import { found } from "./shared"

export const RoutinesGroup = HttpApiBuilder.group(Api, "routines", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const audit = yield* Audit
    const dataDir = yield* DataDir
    const services = yield* Effect.context<Store | Runtime | DataDir | Engines | Secrets | Tools | RoutineFibers>()
    const mine = Effect.flatMap(Actor, (me) => personZone(store, me.id))
    const zoneOf = (timezone: string | null) => (timezone ? Effect.succeed(timezone) : Effect.map(profileOf(store), (p) => p.zone))
    // Whose clock a saved time is in: of whoever set it. The same time saved again keeps its zone.
    const clockZone = (r: RoutineRow, cron: string | null, timed: RoutineSchedule | null) =>
      r.timezone !== null && cron === r.cron && JSON.stringify(timed) === JSON.stringify(r.schedule) ? Effect.succeed(r.timezone) : mine
    const schedule = (cron: string | null, zone: string) =>
      Effect.gen(function* () {
        if (cron === null) return null
        const next = nextRun(cron, new Date(), zone)
        return "error" in next ? yield* Effect.fail(new CronInvalid({ message: next.error })) : next.at
      })
    const run = (id: string, key: string, payload?: unknown) => runRoutine(id, key, payload).pipe(Effect.provide(services))
    // Spec 012: "look first" needs an outside trigger (a watched connector or the webhook); a page to update must be one the routine's agent can reach.
    // Where the runs happen (runIn): a picked chat must be one the person sees; the routine's agent joins it if it isn't
    // there yet (a chat holds 8 agents at most). Own or new: no picked chat kept.
    const runWhere = (agentId: string, runIn: RoutineRunIn | undefined, runChatId: string | null | undefined) =>
      Effect.gen(function* () {
        if (runIn === undefined) return {}
        if (runIn !== "chat") return { runIn, runChatId: null }
        if (!runChatId) return yield* Effect.fail(new RoutineInvalid({ message: "Pick the chat the runs happen in." }))
        const access = yield* store.chatAccess(runChatId)
        const chat = access && (yield* seen).chat(access) ? yield* store.chat(runChatId) : undefined
        if (!chat) return yield* Effect.fail(new RoutineInvalid({ message: "That chat isn't one you can pick." }))
        if (!chat.agentIds.includes(agentId)) {
          if (chat.agentIds.length >= 8) return yield* Effect.fail(new RoutineInvalid({ message: "That chat already has 8 agents. Pick another one." }))
          yield* store.updateChat(runChatId, { agentIds: [...chat.agentIds, agentId] })
        }
        return { runIn, runChatId }
      })
    const settingsOk = (agentId: string | undefined, s: { lookFirst?: boolean | undefined; watch?: unknown; webhook?: unknown; delivery?: RoutineDelivery | undefined }) =>
      Effect.gen(function* () {
        if (s.lookFirst && !s.watch && !s.webhook) return yield* Effect.fail(new RoutineInvalid({ message: "Look first works with a watched connector or the webhook." }))
        const pageId = s.delivery?.pageId
        if (s.delivery?.channels.includes("page") && !pageId) return yield* Effect.fail(new RoutineInvalid({ message: "Pick the page to update." }))
        if (pageId) {
          const page = yield* store.page(pageId)
          // The person's pages, agents' pages, and those of the projects whose crew holds the agent (spec 041).
          const teams = yield* store.teams()
          const crews = (yield* store.projects()).filter((p) => agentId !== undefined && crewOf(p, teams).includes(agentId))
          const reach = ["user", ...crews.map((p) => `project:${p.id}`)]
          if (!page || !(reach.includes(page.scope) || page.scope.startsWith("agent:"))) return yield* Effect.fail(new RoutineInvalid({ message: "That page isn't one this routine can update." }))
        }
        yield* deliveryConnectorsOk(s.delivery?.connectors)
      })
    return h
      .handle("list", () =>
        Effect.gen(function* () {
          const v = yield* seen
          const access = new Map((yield* store.chatAccessAll()).map((c) => [c.id, c]))
          return (yield* store.routines()).filter((r) => { const c = access.get(r.chatId); return !c || v.chat(c) })
        })
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const agent = yield* store.agent(payload.agentId)
          if (!agent) return yield* notFound()
          if (payload.watch && !(yield* store.mcpServerOf(payload.watch.serverId, (yield* Actor).id))) return yield* notFound() // only a connector this person may use
          yield* settingsOk(agent.id, payload)
          const where = yield* runWhere(agent.id, payload.runIn, payload.runChatId)
          return yield* createRoutineFor(store, agent, { ...payload, ...where }, yield* mine).pipe(Effect.mapError((message) => new CronInvalid({ message })))
        })
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const r = yield* store.routine(params.id)
          if (!r) return yield* notFound()
          const cron = payload.cron === undefined ? r.cron : payload.cron
          const enabled = payload.enabled ?? r.enabled
          // Spec 013: turning on a routine whose steps or destinations use a connector that's gone is refused.
          if (enabled && !r.enabled) {
            const graph = r.version !== null ? yield* store.versionOf(r.id, r.version) : undefined
            const used = [...(graph?.nodes ?? []).flatMap((n) => (n.kind === "tool" ? [n.config.serverId] : n.kind === "trigger" && n.config.serverId ? [n.config.serverId] : [])), ...(r.delivery.connectors ?? []).map((d) => d.serverId)]
            const owner = yield* accountOwner(store, r.chatId)
            for (const id of new Set(used)) if (!(yield* store.mcpServerOf(id, owner))) return yield* Effect.fail(new RoutineInvalid({ message: "A step or destination uses a connector that isn't here anymore. Fix it in the steps first." }))
          }
          const timezone = payload.cron ? yield* clockZone(r, payload.cron, r.schedule) : r.timezone
          const zone = yield* zoneOf(timezone)
          const nextRunAt = !enabled ? null : r.schedule ? nextScheduled(r.schedule, zone, Date.now()) : yield* schedule(cron, zone)
          const token = payload.webhook === undefined ? r.token : payload.webhook ? (r.token ?? newToken()) : null
          const agent = yield* store.agent(r.agentId)
          yield* settingsOk(agent?.id, { lookFirst: payload.lookFirst ?? r.lookFirst, watch: r.watch, webhook: token, delivery: payload.delivery ?? r.delivery })
          const { onDayStart, lookFirst, delivery, tell, urgent } = payload
          const where = yield* runWhere(r.agentId, payload.runIn, payload.runChatId)
          return (yield* store.updateRoutine(r.id, { name: payload.name, prompt: payload.prompt, cron, timezone, enabled, nextRunAt, token, onDayStart, lookFirst, delivery, tell, urgent, ...where }))!
        })
      )
      .handle("remove", ({ params }) => store.removeRoutine(params.id))
      .handle("run", ({ params }) => Effect.flatMap(run(params.id, `now-${Date.now()}`), (r) => (r === "missing" ? notFound() : Effect.void)))
      .handle("hook", ({ params, payload }) =>
        Effect.gen(function* () {
          const r = yield* store.routineByToken(params.token)
          if (!r || !r.enabled) return yield* notFound()
          if ((yield* run(r.id, `hook-${Date.now()}`, payload ?? {})) === "full") return yield* Effect.fail(new RoutineQueueFull({ message: "20 events are already waiting for this routine. Try again later." }))
        })
      )
      .handle("history", ({ params, query }) =>
        Effect.gen(function* () {
          if (!(yield* store.routine(params.id))) return yield* notFound()
          return (yield* store.routineRunsOf(params.id, query.before)).map(({ payload: _p, ...run }) => run)
        })
      )
      .handle("clearHistory", ({ params }) =>
        Effect.gen(function* () {
          const r = yield* store.routine(params.id)
          if (!r) return yield* notFound()
          yield* store.clearRoutineRuns(r.id)
          yield* audit.record(Actions.routineHistoryCleared, { target: { id: r.id, name: r.name } })
        })
      )
      .handle("week", ({ query }) =>
        Effect.gen(function* () {
          if (!(query.to > query.from) || query.to - query.from > 31 * 24 * 60 * 60_000) return yield* Effect.fail(new HttpApiError.BadRequest())
          const p = yield* profileOf(store)
          const mine = yield* visibleRoutines
          const runs = (yield* store.routineRunsBetween(query.from, query.to)).filter((r) => mine.has(r.routineId)).map(({ payload: _p, report: _r, ...run }) => run)
          return { runs, planned: plannedRuns((yield* store.routines()).filter((r) => mine.has(r.id)), p.zone, p.start, Math.max(query.from, Date.now()), query.to) }
        })
      )
      .handle("today", () =>
        Effect.gen(function* () {
          const from = yield* briefFrom(store)
          const mine = yield* visibleRoutines
          const t = todayOf((yield* store.routineRunsBetween(from, Date.now() + 1)).filter((r) => mine.has(r.routineId)).map(({ payload: _p, report: _r, ...run }) => run), from)
          return { from, ...t }
        })
      )
      .handle("todayRead", ({ payload }) => store.readRoutineRuns(payload.runIds))
      .handle("activity", ({ payload }) => Effect.flatMap(Actor, (me) => Effect.andThen(noteZone(store, me.id, payload.timeZone), payload.language ? store.setPreference(languageKey(browserProfile(undefined, me.id)), payload.language) : Effect.void)).pipe(Effect.andThen(noteActivity(store)), Effect.asVoid))
      // ---------- flows (spec 013) ----------
      .handle("flow", ({ params }) =>
        Effect.gen(function* () {
          const r = yield* found(store.routine(params.id))
          const graph = r.version !== null ? yield* store.versionOf(r.id, r.version) : undefined
          return { version: graph ? r.version : null, graph: graph ?? synthesizeFlow(r) }
        })
      )
      .handle("flowVersion", ({ params }) =>
        Effect.gen(function* () {
          const graph = yield* store.versionOf(params.id, params.n)
          return graph ? { version: params.n, graph } : yield* notFound()
        })
      )
      .handle("saveFlow", ({ params, payload }) =>
        Effect.gen(function* () {
          const r = yield* found(store.routine(params.id))
          if (payload.baseVersion !== r.version) return yield* Effect.fail(new FlowConflict({ message: "The routine was saved elsewhere meanwhile. Reload it to see the newer version.", version: r.version }))
          yield* flowOk(payload.graph)
          // The trigger sets when the routine runs (the clock, the watch and the webhook read these columns).
          const t = payload.graph.nodes.find((n) => n.kind === "trigger")!.config as Extract<FlowGraph["nodes"][number], { kind: "trigger" }>["config"]
          const cron = t.on === "schedule" ? (t.cron ?? null) : null
          const timed = SCHEDULES[t.on]?.(t) ?? null
          const triggerId = payload.graph.nodes.find((n) => n.kind === "trigger")!.id
          const timezone = cron || timed ? yield* clockZone(r, cron, timed) : r.timezone
          const zone = yield* zoneOf(timezone)
          const nextRunAt = !r.enabled ? null : timed ? nextScheduled(timed, zone, Date.now()) : yield* schedule(cron, zone).pipe(Effect.mapError((e) => new FlowInvalid({ message: e.message, nodeId: triggerId, field: "cron" })))
          if (timed?.kind === "once" && nextRunAt === null) return yield* Effect.fail(new FlowInvalid({ message: "That time has already passed.", nodeId: triggerId, field: "date" }))
          const watching = t.on === "watch" || t.on === "message"
          const watch = watching && t.serverId && t.tool ? { serverId: t.serverId, tool: t.tool, args: t.args ?? {}, ...(t.more?.length && { more: t.more }), ...(t.filter?.trim() && { filter: t.filter.trim() }), ...(t.on === "message" && { each: true }) } : null
          const prompt = payload.graph.nodes.find((n) => n.kind === "agent")?.config as { prompt?: string } | undefined
          const version = yield* store.addVersion(r.id, payload.graph)
          yield* store.updateRoutine(r.id, {
            cron, timezone, nextRunAt, watch, schedule: timed, watchEvery: t.every ?? 5, ...(channelsOf(watch) !== channelsOf(r.watch) && { watchSeen: null, watchAt: null }),
            onDayStart: t.on === "dayStart", lookFirst: watching && !!t.lookFirst, token: t.on === "webhook" ? (r.token ?? newToken()) : null,
            ...(prompt?.prompt && { prompt: prompt.prompt.slice(0, 8000) })
          })
          return { version }
        })
      )
      .handle("testStep", ({ params, payload }) =>
        Effect.gen(function* () {
          const r = yield* found(store.routine(params.id))
          const node = payload.graph.nodes.find((n) => n.id === payload.nodeId)
          if (node?.kind !== "tool") return yield* Effect.fail(new FlowInvalid({ message: "Only a connector tool step can be tested alone.", nodeId: payload.nodeId }))
          return yield* testToolStep(r, node).pipe(Effect.provide(services))
        })
      )
      // A destination tested without sending (FR-016): checked like a save, then the arguments it would post, with the
      // routine's last result in its text field.
      .handle("testDelivery", ({ params, payload }) =>
        Effect.gen(function* () {
          const r = yield* found(store.routine(params.id))
          const agent = yield* store.agent(r.agentId)
          yield* settingsOk(agent?.id, { delivery: { channels: [], connectors: [payload] } })
          const text = (yield* store.lastReport(r.id))?.report || "(the routine's result)"
          const shown = yield* Effect.promise(() => redact(JSON.stringify({ ...payload.args, [payload.textField]: text }, null, 2)))
          return { output: shown, dry: true, error: null }
        })
      )
      .handle("testNewTrigger", ({ payload }) =>
        Effect.gen(function* () {
          yield* found(store.agent(payload.agentId))
          return yield* testTrigger({ watch: null, watchSeen: null, agentId: payload.agentId, prompt: payload.prompt }, payload.trigger, yield* mine).pipe(Effect.provide(services))
        })
      )
      .handle("testTrigger", ({ params, payload }) =>
        Effect.gen(function* () {
          const r = yield* found(store.routine(params.id))
          const trigger = payload.graph.nodes.find((n) => n.kind === "trigger")
          if (trigger?.kind !== "trigger") return yield* Effect.fail(new FlowInvalid({ message: "A routine has exactly one trigger." }))
          const t = trigger.config
          return yield* testTrigger(r, t, yield* clockZone(r, t.on === "schedule" ? (t.cron ?? null) : null, SCHEDULES[t.on]?.(t) ?? null)).pipe(Effect.provide(services))
        })
      )
      .handle("runDetail", ({ params }) =>
        Effect.gen(function* () {
          const run = yield* found(store.routineRun(params.runId))
          if (run.routineId !== params.id) return yield* notFound()
          return { run: runOut(run), steps: (yield* store.stepsOfRun(run.id)).map(stepOut) }
        })
      )
      .handle("stepOutput", ({ params }) =>
        Effect.gen(function* () {
          const run = yield* found(store.routineRun(params.runId))
          const step = yield* found(store.runStep(params.stepId))
          if (run.routineId !== params.id || step.runId !== run.id) return yield* notFound()
          // The path comes from the database (written by flows.ts under dataDir/runs), never from the request.
          const text = step.outputFile ? yield* Effect.promise(() => Bun.file(join(dataDir, step.outputFile!)).text().catch(() => step.output)) : step.output
          return { text }
        })
      )
      .handle("uncertain", () =>
        Effect.gen(function* () {
          const out = []
          const mine = yield* visibleRoutines
          for (const step of yield* store.uncertainSteps()) {
            const run = yield* store.routineRun(step.runId)
            if (run && mine.has(run.routineId)) out.push({ routineId: run.routineId, runId: run.id, stepId: step.id, nodeId: step.nodeId, at: step.startedAt })
          }
          return out
        })
      )
      .handle("resolveStep", ({ params, payload }) =>
        Effect.gen(function* () {
          const run = yield* found(store.routineRun(params.runId))
          if (run.routineId !== params.id) return yield* notFound()
          if (!(yield* resolveStep(run.id, payload.stepId, payload.choice).pipe(Effect.provide(services)))) return yield* new HttpApiError.BadRequest()
        })
      )
  })
)

export const runOut = ({ payload: _p, ...run }: RunRow) => run

// What a watch reads (a change starts it over, its first poll only learning); its filter and runs-per-item don't.
export const channelsOf = (w: { serverId: string; tool: string; args: unknown; more?: unknown } | null) => (w ? JSON.stringify([w.serverId, w.tool, w.args, w.more ?? []]) : "")

// The flow trigger kinds that run at set times other than cron (spec 013), as the routine's schedule column.
export const SCHEDULES: Partial<Record<string, (t: { date?: string | undefined; time?: string | undefined; day?: number | undefined }) => RoutineSchedule | null>> = {
  once: (t) => (t.date && t.time ? { kind: "once", date: t.date, time: t.time } : null),
  monthly: (t) => (t.day && t.time ? { kind: "monthly", day: t.day, time: t.time } : null)
}

export const stepOut = ({ outputFile, mayHaveWritten: _m, ...s }: StepRow) => ({ ...s, full: outputFile !== null })
