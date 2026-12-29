// zorel_wait (spec 063): a command that takes long is left with Zorel, and the agent ends its reply. It is held to the
// rules of the agent's own shell: the same policy and card, the same sandbox. The internet is asked for each time.
// It also waits for a time (`after`): nothing runs, so nothing is asked.
import { Effect } from "effect"
import { mkdirSync } from "node:fs"
import { projectFor } from "#server/memory/chat"
import { commandBox } from "../engines/command-box"
import { ensureReach, reachOf } from "../engines/fs-scope"
import { cardText, decideCommand, TOO_LARGE } from "../engines/policy"
import { WAITS } from "../runtime/waits"
import { firstOf } from "#server/lib/text"
import { personZone } from "#server/routines/time-profile"
import { compact, guarded, textResult } from "#server/connectors/tools"
import { DECLINED } from "./connectors"
import type { TurnToolCtx, TurnToolModule } from "./context"

const WHY_MAX = 80
export const WAIT_TOOL = {
  name: "zorel_wait",
  description:
    "Wait without staying in your reply: leave it with Zorel, end your turn, and you're called back. Either a command that takes more than about two minutes (a test suite, a build, a deploy, `gh pr checks --watch`): command: the exact shell command, run in the project folder; minutes: its limit (60 unless you say more, at most 360); internet: true if it needs it (the user is asked). Or a time, only when no command would wait by itself (\"look again in 30 minutes\"): after: minutes from now, 1 to 1440, without command, minutes or internet. Both take why: a few words for the user, in their language (\"the full test suite\"). Then end your turn with a line for the user. Never sleep, poll, or run it a second time yourself. With id: what it printed so far, or the time it waits for; with id and stop true: ends it. Not for a server that stays up (zorel_preview).",
  inputSchema: {
    properties: { command: { type: "string" }, after: { type: "integer", minimum: 1, maximum: 1440 }, why: { type: "string" }, minutes: { type: "integer", minimum: 1, maximum: 360 }, internet: { type: "boolean" }, id: { type: "string" }, stop: { type: "boolean" } }
  },
  writes: true
} as const

/** "14:30", where the person is. */
const clock = Effect.fnUntraced(function* ({ rt, person }: TurnToolCtx, at: number) {
  const zone = yield* personZone(rt.store, person)
  return `${new Date(at).toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" })} (${zone})`
})

const known = Effect.fnUntraced(function* (ctx: TurnToolCtx, id: string, stop: boolean) {
  const { rt, chat, agent, step, finish } = ctx
  const w = yield* rt.store.wait(id)
  if (!w || w.chatId !== chat.id) return textResult(`Nothing running or kept with the id ${id} in this chat.`, true)
  if (stop && w.agentId !== (agent?.id ?? null)) return textResult("A teammate left it running: only they or the user can stop it.", true)
  const s = yield* step(`${stop ? "Stop" : "Read"}: ${w.why}`, WAIT_TOOL.name)
  if (stop) yield* rt.stopWait(id, "agent")
  const now = (yield* rt.store.wait(id)) ?? w
  if (now.until !== null) {
    const at = yield* clock(ctx, now.until)
    yield* finish(s, "ok")
    return textResult(now.state === "running" ? `Waiting until ${at}. Don't wait here: end your turn, you're called back then.` : now.state === "stopped" ? `The wait until ${at} was cancelled.` : `The time came: ${at}.`)
  }
  const state = now.state === "running" ? "Still running. Don't wait here: end your turn, you're called back when it ends." : `It is over (${now.state}${now.exitCode === null ? "" : `, exit code ${now.exitCode}`}).`
  yield* finish(s, "ok")
  return compact(chat.id, guarded(textResult(`${state}\n\n${rt.waitOutput(id) || "It printed nothing."}`), "the command"))
})

const folderOf = Effect.fnUntraced(function* ({ rt, chat, agent }: TurnToolCtx) {
  const project = projectFor(chat, chat.projectId ? yield* rt.store.project(chat.projectId) : undefined, agent?.id)
  return { project, cwd: rt.workspace.cwdOf(chat.id, project) }
})

const given = (value: unknown) => value !== undefined && value !== null && value !== "" && value !== false

const timeCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, args: Record<string, unknown>) {
  const { rt, chat, row, agent, step, finish, keep, onWrite } = ctx
  if (given(args.command) || given(args.minutes) || given(args.internet)) return textResult("after waits for a time and takes only why: leave out command, minutes and internet. To run something, give command (minutes is its limit) without after.", true)
  const after = args.after
  if (typeof after !== "number" || !Number.isInteger(after) || after < 1 || after > WAITS.maxAfter) return textResult(`after is a whole number of minutes from now, 1 to ${WAITS.maxAfter}.`, true)
  const why = whyOf(args)
  if (!why) return textResult("Give why (a few words for the user) with after.", true)
  const { cwd } = yield* folderOf(ctx)
  const s = yield* step(why, WAIT_TOOL.name)
  const kept = (status: "ok" | "error", result: string) => keep({ tool: WAIT_TOOL.name, args: `after ${after} min`, status, result, title: why, detail: "" })
  onWrite()
  const until = WAITS.now() + after * WAITS.minuteMs
  const w = yield* rt.startWait(chat, row, agent, { command: "", cwd, why, limitMs: after * WAITS.minuteMs, box: [], until })
  if (typeof w === "string") {
    kept("error", w)
    yield* finish(s, "error", w)
    return textResult(w, true)
  }
  kept("ok", "")
  yield* finish(s, "ok")
  return textResult(`Waiting, id ${w.id}, until ${yield* clock(ctx, until)}. End your turn now with a line telling the user when you'll go on: you're called back here then.`)
})

const whyOf = (args: Record<string, unknown>) => firstOf((typeof args.why === "string" ? args.why : "").replace(/\s+/g, " ").trim(), WHY_MAX)

const waitCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, args: Record<string, unknown>) {
  const { rt, chat, row, agent, step, finish, keep, onWrite } = ctx
  if (typeof args.id === "string" && args.id) return yield* known(ctx, args.id, args.stop === true)
  if (args.after !== undefined && args.after !== null) return yield* timeCall(ctx, args)
  const command = typeof args.command === "string" ? args.command.trim() : ""
  const why = whyOf(args)
  if (!command || !why) return textResult("Give command (what to run) and why (a few words for the user), or the id of one already running.", true)
  if (!cardText(command)) return textResult(TOO_LARGE, true)
  const minutes = Math.min(WAITS.maxMinutes, Math.max(1, typeof args.minutes === "number" && Number.isFinite(args.minutes) ? args.minutes : WAITS.defaultMinutes))
  const network = args.internet === true
  const access = rt.turnAccess(agent, row)
  const { project, cwd } = yield* folderOf(ctx)
  const reach = reachOf(rt.dataDir, chat.id, agent?.id)
  yield* Effect.sync(() => {
    ensureReach(reach)
    if (!project?.path) mkdirSync(cwd, { recursive: true })
  })
  const box = access === "full" ? [] : commandBox({ cwd, reach, network })
  const s = yield* step(why, WAIT_TOOL.name, command)
  const kept = (status: "ok" | "refused" | "error", result: string) => keep({ tool: WAIT_TOOL.name, args: command, status, result, title: why, detail: command })
  if (access !== "full" && (network || decideCommand(access, command, cwd, box !== undefined) === "ask")) {
    const params = { command, cwd, network, minutes }
    const outcome = yield* rt.askApproval(chat, row, agent, s, { kind: "command", tool: WAIT_TOOL.name, summary: `Leave running: ${firstOf(command, 200)}`, args: command, cwd, params, about: { what: "wait", network, minutes } })
    if (outcome === "denied" || outcome === "expired") {
      kept("refused", "")
      yield* finish(s, "refused")
      return textResult(DECLINED, true)
    }
  }
  onWrite()
  const w = yield* rt.startWait(chat, row, agent, { command, cwd, why, limitMs: minutes * WAITS.minuteMs, box: box ?? [] })
  if (typeof w === "string") {
    kept("error", w)
    yield* finish(s, "error", w)
    return textResult(w, true)
  }
  kept("ok", "")
  yield* finish(s, "ok")
  return textResult(`Running, id ${w.id}, limit ${minutes} min. End your turn now with a line telling the user what is running: you're called back here when it ends.`)
})

export const wait: TurnToolModule = { defs: [WAIT_TOOL], handle: (ctx, _name, args) => waitCall(ctx, args) }
