// A turn's tools (zorel_* and the connectors'): which ones it lists, and the one call every tool goes through
// (the allow-list first, then the handler of the tool's family, by name). Steps and approvals are persisted and
// published by the handlers.
import type { Agent, Chat } from "@zorel/contracts"
import type { WorkStep } from "@zorel/contracts/events"
import { STEP_CUT } from "@zorel/contracts/steps"
import { Cause, Effect, Exit } from "effect"
import { BROWSER_TOOLS } from "#server/browser/browser-tools"
import { profileOf } from "#server/browser/browser"
import { pinBudget } from "#server/memory/chat"
import { COMPUTER_TOOLS } from "#server/computer/computer"
import { pinned, scopesOf } from "#server/memory/context"
import type { Repository } from "../db"
import { desktopTools } from "#server/computer/desktop-apps"
import { desktopBin } from "#server/computer/desktop"
import type { TurnTools } from "../engines"
import { picked } from "#server/memory/file-skills"
import { mcpRoute, permissionsOf, REQUEST_ACCESS_TOOL } from "#server/access/permissions"
import { PREVIEW_TOOL } from "#server/workspace/preview"
import type { OpenTools, RuntimeCore } from "../runtime/core"
import { ev } from "../runtime/policy"
import { REMOTE_TOOLS } from "#server/computer/ssh"
import { ASK_TOOL, deferredServers, findToolsTool, KNOWLEDGE_TOOLS, MEETINGS_TOOL, MEMORY_TOOL, OPEN_WORK_TOOL, PASS_TOOL, READ_RESULT_TOOL, REMEMBER_TOOL, ROUTINES_TOOL, SKILL_TOOLS, REVIEW_TOOL, TASK_BOARD_TOOL, TASK_TOOL, TEAM_TOOLS, USE_TOOL_TOOL, withheldTools } from "#server/agents/team"
import { reach } from "#server/connectors/connections"
import { exposedName, freeName, NO_TOOLS, type Session, textResult, type ToolDef } from "#server/connectors/tools"
import { ownedStore } from "#server/access/visibility"
import { INSIDE } from "#server/whatsapp/rules"
import { access } from "./access"
import { ARTIFACT_TOOLS, artifacts, focusNote } from "./artifacts"
import { ask } from "./ask"
import { browser } from "./browser"
import { BOARD_TOOLS, boards } from "./boards"
import { COMMENT_TOOLS, comments } from "./comments"
import { computer, desktopApps } from "./computer"
import { connectors as connectorTools, readResults, routeCall } from "./connectors"
import type { McpRoute, TurnToolCtx, TurnToolHandler, TurnToolModule } from "./context"
import { DOC_TOOLS, docs } from "./docs"
import { knowledge } from "./knowledge"
import { meetings } from "./meetings"
import { memory, skills } from "./memory"
import { preview } from "./preview"
import { remote } from "./remote"
import { routines } from "./routines"
import { SHEET_TOOLS, sheets } from "./sheets"
import { tasks } from "./tasks"
import { team } from "./team"
import { answer } from "./tool-effects"
import { vault, VAULT_TOOLS } from "./vault"
import { wait, WAIT_TOOL } from "./wait"
import { whatsapp, whatsappReach, WHATSAPP_TOOLS } from "./whatsapp"

const MODULES: ReadonlyArray<TurnToolModule> = [ask, preview, wait, tasks, team, remote, memory, skills, routines, knowledge, meetings, access, computer, desktopApps, browser, vault, whatsapp, connectorTools, readResults, artifacts, docs, sheets, boards, comments]
// Tool name → its family's handler. A name in none of them is a connector's tool (routeCall).
const HANDLERS: Readonly<Record<string, TurnToolHandler>> = Object.fromEntries(MODULES.flatMap((m) => m.defs.map((d) => [d.name, m.handle])))


// The reading tools with nothing to read in this chat, for this agent (they come back once there is).
const idleTools = (rt: RuntimeCore, chat: Chat, agent: Agent | undefined, mem: Pick<Repository, "activeMemories">) =>
  Effect.gen(function* () {
    const scopes = scopesOf(chat, agent?.id ?? null)
    const who = agent?.id ?? null
    const active = yield* mem.activeMemories(scopes)
    const skills = (yield* mem.activeMemories(scopes, "skill", undefined, who)).length + picked(yield* rt.store.preference("fileSkills"), who).length
    const idle = new Set<string>()
    if (active.length <= pinned(active, pinBudget()).length) idle.add(MEMORY_TOOL.name) // every memory is in the prompt already
    if (!(yield* rt.store.hasPages(scopes))) for (const t of ["zorel_knowledge_search", "zorel_knowledge_read"]) idle.add(t)
    if (!skills) idle.add("zorel_read_skill")
    return idle
  })

// `fixed`: a native session's gateway (one URL for the whole session); without it, one URL per turn.
// `onWrite`: a tool that writes (or is sensitive) is about to run; the turn has acted, so failover won't repeat it.
// `keep` saves a finished step on the reply (stamped with where its text stands: tools run while the model waits).
// `settled` waits for the words the agent wrote before calling a tool to go out first (they sit in the text batch),
// so the tool's step comes after them, live and in its `at`.
export const makeOpenTools = (rt: RuntimeCore) => {
  const { store, hub, gateway, dataDir, turnAccess } = rt
  const openTools: OpenTools = Effect.fn("turn.openTools")(function* (chat, row, agent, keep, onWrite, fixed, onFinished = () => {}, settled = async () => {}) {
    const routes = new Map<string, McpRoute>()
    const person = yield* rt.personOfTurn(chat.id, row)
    const connectors = hub.as(person) // the accounts of whoever asked (spec 030)
    const mem = ownedStore(store, person) // the memory tools hear and keep this person's facts
    // Whose site logins the agent's browser holds: this person's, or the project's when it shares one (spec 014).
    const shared = chat.projectId ? (yield* store.project(chat.projectId))?.sharedBrowser : false
    const browserProfile = profileOf(agent?.id, shared ? `p-${chat.projectId}` : person)
    const perms = permissionsOf(agent)
    const askFirst = turnAccess(agent, row) === "ask"
    const defs: ToolDef[] = []
    const services: Array<{ id: string; name: string; defs: ToolDef[] }> = [] // each connector's tools: listed, or found on demand when the service is big
    const withheld = withheldTools(agent) // by the agent's memory mode and knowledge access
    // The one answer to "may this turn use the tool": what it lists and what it may call both ask it.
    const allows = (name: string) => !withheld.has(name)
    const step = (title: string, tool: string, detail = "", args?: unknown) =>
      Effect.andThen(Effect.promise(settled), store.addStep({ turnId: row.id, kind: "tool", title, tool, detail, files: [], status: "running", ...(args !== undefined && { args: JSON.stringify(args) }) }).pipe(Effect.tap((s) => rt.publish(chat.id, ev("step-started", { step: s })))))
    // `cap`: the live step's output is cut short (300); a tool whose output is what the chat shows (a question's answer) names its own.
    const finish = (s: WorkStep, status: WorkStep["status"], output = "", cap = 300) =>
      store.finishStep(s, { status, output: output.slice(0, cap) }).pipe(Effect.tap((done) => rt.publish(chat.id, ev("step-finished", { step: done }))), Effect.tap((done) => Effect.sync(() => onFinished(done))))
    for (const s of (yield* store.mcpServersFor(chat.projectId, person))) {
      const reaching = reach(s, chat, row.personId !== null) // a person's own connector in a shared channel (connections.ts)
      if (reaching === "hidden") continue
      const listed = yield* connectors.tools(s).pipe(
        Effect.catch((e) =>
          Effect.gen(function* () {
            const msg = `Didn't connect: ${e.message}`
            keep({ tool: s.name, args: "", status: "error", result: msg })
            yield* finish(yield* step(`Connect ${s.name}`, s.name), "error", msg)
            return []
          })
        )
      )
      const own: ToolDef[] = []
      services.push({ id: s.id, name: s.name, defs: own })
      for (const t of listed) {
        const r = mcpRoute(perms, s, t, askFirst)
        if (!r.expose) continue
        const name = freeName(exposedName(s.name, t.name), routes)
        routes.set(name, { server: s.id, name: s.name, tool: t.name, approve: r.approve || reaching === "ask", writes: t.cls !== "read", alwaysKey: reaching === "ask" ? null : r.alwaysKey, channel: reaching === "ask" })
        own.push({ name, description: t.description, inputSchema: t.inputSchema })
      }
    }
    // Many MCP tools cost tokens in every request: a big service is found on demand instead (specs 005, 052); the small
    // ones stay listed, so calling them costs one trip.
    const behind = deferredServers(services)
    const mcpDefs = services.filter((s) => behind.has(s.id)).flatMap((s) => s.defs) // found on demand
    const deferred = mcpDefs.length > 0
    if (deferred) for (const t of [findToolsTool(services.filter((s) => behind.has(s.id) && s.defs.length > 0)), USE_TOOL_TOOL]) defs.push({ name: t.name, description: t.description, inputSchema: t.inputSchema })
    defs.push(...services.filter((s) => !behind.has(s.id)).flatMap((s) => s.defs))
    // The chat's browser: Zorel's own tools, always there. Reading never asks; acting asks when the agent's
    // access is "ask", like any tool that writes.
    if (perms.browser) for (const t of [...BROWSER_TOOLS, ...(agent ? VAULT_TOOLS : [])]) defs.push({ name: t.name, description: t.description, inputSchema: t.inputSchema })
    // Its own Linux computer (spec 009): tools that run there, never on this machine.
    if (perms.computer === "container") defs.push(...COMPUTER_TOOLS)
    // The person's computer apps given to this agent (spec 008), once agent-desktop is installed.
    const apps = desktopBin(dataDir) ? (perms.apps ?? []) : []
    defs.push(...desktopTools(apps))
    // Only tools whose results can be shortened (MCP, browser) need a way to read the rest (tools.ts compact).
    if (defs.some((d) => allows(d.name))) defs.push({ name: READ_RESULT_TOOL.name, description: READ_RESULT_TOOL.description, inputSchema: READ_RESULT_TOOL.inputSchema })
    // The team (team.ts): reading is free; creating or changing an agent is always a proposal the person approves.
    // Each tool's description costs tokens in every session: the ones that only read something are offered once
    // there is something to read (memories past the prompt's budget, a page, a skill); writing ones stay.
    const useless = yield* idleTools(rt, chat, agent, mem)
    for (const t of [...TEAM_TOOLS, TASK_TOOL, REVIEW_TOOL, TASK_BOARD_TOOL, ASK_TOOL, MEMORY_TOOL, REMEMBER_TOOL, ROUTINES_TOOL, PREVIEW_TOOL, ...(rt.engines.runsCommands?.(row.model) === false ? [] : [WAIT_TOOL]), MEETINGS_TOOL, ...(agent?.builtin === "meetings" ? [OPEN_WORK_TOOL] : []), ...KNOWLEDGE_TOOLS, ...SKILL_TOOLS, ...(agent ? [REQUEST_ACCESS_TOOL] : []), ...(agent?.builtin === "installer" ? REMOTE_TOOLS : []), ...(row.depth > 0 ? [PASS_TOOL] : [])])
      if (!useless.has(t.name)) defs.push({ name: t.name, description: t.description, inputSchema: t.inputSchema })
    // WhatsApp (spec 065): only once there is a conversation this agent may touch from here.
    const contact = yield* whatsappReach(rt, chat, row, agent, person)
    if (contact.reach.length) for (const t of WHATSAPP_TOOLS) defs.push({ name: t.name, description: t.description, inputSchema: t.inputSchema })
    // Artifacts (spec 044): read and edit documents, sheets and boards live, with the agent shown as present.
    // What the person has open beside the chat (the Conversa panel) is said once, on the general artifact tools.
    const focus = row.artifactContext ?? undefined // kept on the turn: a failover attempt or a retry has it too
    for (const t of ARTIFACT_TOOLS) defs.push({ name: t.name, description: focus ? `${t.description} ${focusNote(focus)}` : t.description, inputSchema: t.inputSchema })
    for (const t of [...DOC_TOOLS, ...SHEET_TOOLS, ...BOARD_TOOLS, ...COMMENT_TOOLS]) defs.push({ name: t.name, description: t.description, inputSchema: t.inputSchema })
    defs.splice(0, defs.length, ...defs.filter((d) => allows(d.name)))
    if (!defs.length) {
      fixed?.update(NO_TOOLS)
      return { tools: undefined as TurnTools | undefined, close: () => {} }
    }

    // Knowledge pages read in this chat (staleWrite), kept across its turns.
    const pagesRead = rt.pagesReadBy.get(chat.id) ?? new Map<string, number>()
    rt.pagesReadBy.set(chat.id, pagesRead)
    const dispatch: TurnToolCtx["call"] = (name, args) => {
      if (!allows(name)) return Effect.succeed(textResult(`You don't have ${name}: the user turned it off for you.`, true))
      // In a contact's chat, what a tool brings from elsewhere must not leave without the person's OK: kept from here on.
      const marked = contact.own && !INSIDE.includes(name) ? store.updateWhatsappConversation(contact.own.id, { readElsewhere: true }) : Effect.void
      return Effect.andThen(marked, Effect.suspend(() => {
        const open = new Map<string, WorkStep>() // this call's steps still running
        return (HANDLERS[name] ?? routeCall)(
          {
            ...ctx,
            step: (title, tool, detail) => Effect.tap(step(title, tool, detail, args), (s) => Effect.sync(() => open.set(s.id, s))), // the step keeps this call's params (spec 047)
            finish: (s, ...how) => Effect.tap(finish(s, ...how), () => Effect.sync(() => open.delete(s.id)))
          },
          name,
          args
        ).pipe(Effect.onInterrupt(() => Effect.forEach([...open.values()], (s) => finish(s, "refused", STEP_CUT), { discard: true })))
      }))
    }
    // The one place a tool runs: the engines call it and wait for a promise. A refusal is an answer; anything else that
    // goes wrong rejects, as a handler that throws would. When the turn is over, what its tools were doing stops too.
    const over = new AbortController()
    const runFork = Effect.runForkWith(yield* Effect.context<never>())
    const call: Session["call"] = (name, args) =>
      Effect.runPromiseExit(answer(dispatch(name, args)), { signal: over.signal }).then((end) => {
        if (Exit.isSuccess(end)) return end.value
        if (Cause.hasInterruptsOnly(end.cause)) return textResult(STEP_CUT, true)
        throw Cause.squash(end.cause)
      })
    const ctx: TurnToolCtx = { rt, ports: rt.artifactPorts.current ?? {}, chat, row, agent, person, connectors, mem, browserProfile, perms, askFirst, apps, routes, mcpDefs, deferred, pagesRead, keep, onWrite, step, finish, call: dispatch }
    // The turn is over: the live rooms the agent held let go. It logs what fails.
    const release = () => {
      over.abort()
      const held = rt.artifactPorts.current
      if (held) runFork(held.finishTurn(row.id))
    }
    if (fixed) {
      fixed.update({ tools: defs, call })
      return { tools: { url: fixed.url, defs, call } as TurnTools, close: () => { fixed.update(NO_TOOLS); release() } }
    }
    const session = gateway.open({ tools: defs, call })
    return { tools: { url: session.url, defs, call } as TurnTools, close: () => { session.close(); release() } }
  })
  return openTools
}
