import { Api, ChatNeedsAgentError } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { rmSync } from "node:fs"
import { join } from "node:path"
import { consolidate, prepare, projectFor } from "#server/memory/chat"
import { DataDir } from "#server/storage/data-dir"
import { Git } from "#server/git/git"
import { MAX_AFTER, snippet } from "#server/memory/context"
import { Store } from "../db"
import { pinnedAfter } from "#server/runtime/chat-model"
import { Engines, splitModel } from "../engines"
import { channelPolicy, ownedStore } from "#server/access/visibility"
import { ENDED, OpenSockets } from "#server/server-mode/live-sessions"
import { Actor, People } from "#server/access/access"
import { Actions, Audit, changed } from "#server/access/audit"
import { Runtime } from "../runtime"
import { notFound, projectOk, seen, validAgents } from "./route-helpers"
import { Pricing } from "#server/accounts/pricing"
import { Workspace } from "#server/workspace/workspace"
import { Terminals } from "#server/workspace/terminals"
import { ChatFiles } from "./chat-files"
import { ChatGit } from "./chat-git"
import { ChatTurns } from "./chat-turns"
import { chatHandlers, found } from "./shared"

export const CHARS_PER_TOKEN = 4 // rough, provider-neutral: the meter says it is an estimate

// The chat itself: list, create, people, settings, removal, search, order, messages and its context. Its git
// (chat-git.ts), folder (chat-files.ts) and turns (chat-turns.ts) are built apart and served by the same group.
const ChatCore = Effect.gen(function* () {
  const store = yield* Store
  const dataDir = yield* DataDir
  const workspace = yield* Workspace
  const audit = yield* Audit
  const pricing = yield* Pricing
  const services = yield* Effect.context<Store | Engines | DataDir>()
  const engines = yield* Engines
  const runtime = yield* Runtime
  const terminals = yield* Terminals
  const git = yield* Git
  return chatHandlers({
    list: () =>
      Effect.gen(function* () {
        const v = yield* seen
        const access = new Map((yield* store.chatAccessAll()).map((c) => [c.id, c]))
        return (yield* store.chats()).filter((c) => v.chat(access.get(c.id) ?? { projectId: c.projectId, ownerId: null, visibility: c.visibility, people: c.people }))
      })
    ,
    create: ({ payload }) =>
      Effect.gen(function* () {
        if (!(yield* projectOk(store, payload.projectId)) || !(yield* validAgents(store, payload.agentIds, payload.projectId))) return yield* notFound()
        // A channel may start with no agent (spec 030): it can't be sent to until one is added (runtime send refuses).
        const { people = [], ...input } = payload
        const directory = yield* People
        if (people.some((id) => !directory.exists(id))) return yield* notFound() // only the team's people (none besides you locally)
        // Private (only its creator sees it) unless it names other people: then shared with them (spec 030).
        return yield* store.createChat({ ...input, ownerId: (yield* Actor).id, people: people.map((personId) => ({ personId, role: "member" as const })) })
      })
    ,
    people: ({ params, payload }) =>
      Effect.gen(function* () {
        const access = yield* store.chatAccess(params.id)
        const v = yield* seen
        if (!access || !v.chat(access)) return yield* notFound()
        if (!channelPolicy(access, (yield* Actor).id).mayEditPeople(payload.people)) return yield* new HttpApiError.Forbidden()
        const directory = yield* People
        if (payload.people.some((p) => !directory.exists(p.personId))) return yield* notFound()
        yield* store.setChatPeople(params.id, payload.people)
        // Who left stops hearing it now: what they have open (its stream, its documents) was checked when it opened.
        const now = yield* store.chatAccess(params.id)
        const sockets = yield* OpenSockets
        for (const { personId } of access.people) if (!now || !channelPolicy(now, personId).sees) sockets?.end({ personId }, ENDED.changed)
        return yield* found(store.chat(params.id))
      })
    ,
    update: ({ params, payload }) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        if (!chat || (payload.agentIds && !(yield* validAgents(store, payload.agentIds, chat.projectId)))) return yield* notFound()
        if (payload.agentIds?.length === 0) return yield* new ChatNeedsAgentError()
        // Picking a model (or its account) pins the chat to it; "Automatic" (modelPinned: false) unpins it and gives the
        // chat its leader's model and account back, which the chat's own work (summary, memory, context meter) uses.
        const pinned = pinnedAfter(payload)
        const leadId = payload.agentIds?.[0] ?? chat.agentIds[0]
        const lead = pinned === false && leadId ? yield* store.agent(leadId) : undefined
        const leadSetting = lead ? { model: lead.model, accountId: lead.accountId } : {}
        const updated = yield* found(store.updateChat(params.id, { ...payload, ...leadSetting, modelPinned: pinned }))
        // The level agents work at is a security choice: it leaves a record, like the same choice on an agent.
        if (payload.access !== undefined && payload.access !== chat.access) yield* audit.record(Actions.chatAccessChanged, { target: { id: chat.id, name: chat.title }, ...changed(chat, updated, ["access"] as const) })
        return updated
      })
    ,
    // Spec 030: the channel's worktrees (its own folder, then each agent's) with their state against the base.
    worktrees: ({ params }) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        const project = chat?.projectId ? yield* store.project(chat.projectId) : undefined
        if (!chat || !project?.path) return yield* notFound()
        const repo = project.path
        const own = chat.worktree ? [{ agentId: null, path: chat.worktree, branch: (yield* Effect.orDie(git.status(chat.worktree))).branch ?? "" }] : []
        const agents = Object.entries(chat.agentWorktrees).map(([agentId, w]) => ({ agentId, path: w.path, branch: w.branch }))
        return yield* Effect.forEach([...own, ...agents], (w) => Effect.map(Effect.orDie(git.worktreeSummary(repo, w.path, w.branch)), (s) => ({ ...w, ...s })), { concurrency: 4 })
      })
    ,
    remove: ({ params }) =>
      Effect.gen(function* () {
        // Its worktrees (its own and its agents', spec 016) go with it when nothing in them would be lost (else they
        // stay on disk, with their branches).
        const chat = yield* store.chat(params.id)
        const project = chat?.projectId ? yield* store.project(chat.projectId) : undefined
        const trees = chat && project?.path ? [...Object.values(chat.agentWorktrees).map((w) => w.path), ...(chat.worktree ? [chat.worktree] : [])] : []
        for (const dir of trees) {
          const removed = yield* Effect.orElseSucceed(git.removeWorktree(project!.path!, dir), () => false)
          if (!removed) yield* Effect.logInfo("worktree kept: it has uncommitted changes or ignored files of its own", { chatId: params.id, worktree: dir })
        }
      }).pipe(
        Effect.andThen(store.removeChat(params.id)),
        Effect.andThen(runtime.release(params.id)), // its sessions and open streams end, nothing kept live for it (spec 011)
        Effect.tap(() =>
          Effect.sync(() => {
            rmSync(join(dataDir, "attachments", params.id), { recursive: true, force: true })
            for (const s of terminals.of(params.id)) terminals.close(s.id) // its shells end with it
          })
        )
      )
    ,
    search: ({ query }) =>
      Effect.gen(function* () {
        const v = yield* seen
        const access = new Map((yield* store.chatAccessAll()).map((c) => [c.id, c]))
        const rows = (yield* store.searchMessages(query.q.trim())).filter((m) => { const c = access.get(m.chatId); return !!c && v.chat(c) })
        return rows.map((m) => ({ chatId: m.chatId, messageId: m.id, at: m.at, snippet: snippet(m.text, query.q.trim()) }))
      })
    ,
    reorder: ({ payload }) =>
      Effect.gen(function* () {
        const v = yield* seen
        const shown = new Set((yield* store.chatAccessAll()).filter((c) => v.chat(c)).map((c) => c.id))
        return yield* store.reorderChats(payload.projectId, payload.ids.filter((id) => shown.has(id))) // only what the person sees
      })
    ,
    messages: ({ params, query }) => query.before === undefined
      ? store.messages(params.id)
      : Effect.flatMap(store.chat(params.id), (chat) => store.messagesWindow(params.id, chat?.summaryUntil ?? 0, query.before!, query.limit ?? 100)),
    // The slash commands of the chat's engine, read in the folder the agents work in (Claude Code only).
    commands: ({ params }) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        if (!chat) return yield* notFound()
        if (splitModel(chat.model).provider !== "claude-cli") return []
        const project = chat.projectId ? yield* store.project(chat.projectId) : undefined
        const account = yield* store.account(chat.accountId ?? "claude-default")
        return yield* engines.commands?.(account?.home ?? undefined, workspace.cwdOf(chat.id, projectFor(chat, project))) ?? Effect.succeed([])
      })
    ,
    // The next turn as the lead would get it, measured part by part.
    context: ({ params }) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        if (!chat) return yield* notFound()
        const lead = chat.agentIds[0] ? yield* store.agent(chat.agentIds[0]) : undefined
        const turn = yield* prepare(ownedStore(store, (yield* Actor).id), chat, lead, chat.model, dataDir, undefined)
        const since = yield* store.messagesAfter(chat.id, chat.summaryUntil)
        const tokens = (chars: number) => Math.ceil(chars / CHARS_PER_TOKEN)
        const sizes = turn.parts ?? { instructions: turn.system.length, memories: 0, skills: 0, summary: 0 }
        const parts = [
          { id: "instructions" as const, tokens: tokens(sizes.instructions) },
          { id: "memories" as const, tokens: tokens(sizes.memories) },
          { id: "skills" as const, tokens: tokens(sizes.skills) },
          { id: "summary" as const, tokens: tokens(sizes.summary) },
          { id: "messages" as const, tokens: tokens(turn.messages.reduce((n, m) => n + m.text.length, 0)) }
        ]
        return {
          model: chat.model,
          windowTokens: pricing.contextWindow(chat.model),
          usedTokens: parts.reduce((n, x) => n + x.tokens, 0),
          parts,
          messagesSinceSummary: since.length,
          compactAfter: MAX_AFTER,
          lastInputTokens: since.findLast((m) => m.role === "assistant" && m.inputTokens > 0)?.inputTokens ?? null
        }
      })
    ,
    consolidate: ({ params }) =>
      consolidate(params.id, "all", (saved) => runtime.remembered(params.id, saved)).pipe(
        Effect.provide(services),
        Effect.catchTags({ NotFound: () => notFound(), Busy: () => Effect.fail(new HttpApiError.Conflict()) })
      )
    ,
  })
})

export const Chats = HttpApiBuilder.group(Api, "chats", (h) =>
  Effect.gen(function* () {
    return h.handleAll({ ...(yield* ChatCore), ...(yield* ChatGit), ...(yield* ChatFiles), ...(yield* ChatTurns) })
  })
)
