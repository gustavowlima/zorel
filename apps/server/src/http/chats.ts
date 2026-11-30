import { buildTrace } from "../trace.ts"
import { Api, ChatNeedsAgentError, GitFailed, PreviewFailed, UndoConflict } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiError } from "effect/http-api"
import { existsSync, rmSync } from "node:fs"
import { join } from "node:path"
import { ask, consolidate, DataDir, prepare } from "../chat.ts"
import * as Git from "../git.ts"
import { MAX_AFTER, snippet } from "../context.ts"
import { Store } from "../db.ts"
import { pinnedAfter } from "../chat-model.ts"
import { Engines, splitModel } from "../engines.ts"
import { claudeCommands } from "../engines/claude-sdk.ts"
import { channelPolicy } from "../visibility.ts"
import { Actor, People } from "../access.ts"
import { Actions, Audit, changed } from "../audit.ts"
import { Runtime } from "../runtime.ts"
import { notFound, projectOk, seen, validAgents } from "../route-helpers.ts"
import { Pricing } from "../pricing.ts"
import { chatFolder, Workspace } from "../workspace.ts"
import { projectFor } from "../chat.ts"
import { createFile, FsError, inside, moveInto, osCommand, readText, renamePath, restore, trash, writeText } from "../fs-ops.ts"
import { findIn, findPattern, globsOf } from "../find.ts"
import { listProcs } from "../procs.ts"
import { closeTerminal, scriptsOf, serversUnder, terminalsOf } from "../terminals.ts"
import { found, ownedBy } from "./shared.ts"

export const CHARS_PER_TOKEN = 4 // rough, provider-neutral: the meter says it is an estimate

export const Chats = HttpApiBuilder.group(Api, "chats", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const dataDir = yield* DataDir
    const workspace = yield* Workspace
    const audit = yield* Audit
    const pricing = yield* Pricing
    const services = yield* Effect.context<Store | Engines | DataDir>()
    const runtime = yield* Runtime
    // git/gh refusals go back to the person as GitFailed with git's own message.
    const gitTry = <A>(f: () => Promise<A>) =>
      Effect.tryPromise({ try: f, catch: (e) => new GitFailed({ message: e instanceof Error ? e.message : String(e) }) })
    // A git step in the audit log, on the chat's project.
    const gitAudit = (chatId: string, a: (typeof Actions)[keyof typeof Actions], after: Record<string, unknown>) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(chatId)
        const project = chat?.projectId ? yield* store.project(chat.projectId) : undefined
        yield* audit.record(a, { target: { id: project?.id ?? chatId, name: project?.name ?? chat?.title ?? chatId }, after })
      })
    // An agent's own worktree in a chat, with the chat and its project; refused while that agent is at work there.
    const agentWorktree = (chatId: string, agentId: string) =>
      Effect.gen(function* () {
        const chat = yield* store.chat(chatId)
        const wt = chat?.agentWorktrees[agentId]
        const project = chat?.projectId ? yield* store.project(chat.projectId) : undefined
        if (!chat || !wt || !project?.path) return yield* notFound()
        // Spec 030 (D7): in a shared channel only its owners join or discard a worktree; the others see it.
        const access = yield* store.chatAccess(chat.id)
        if (access && !channelPolicy(access, (yield* Actor).id).mayManageWorktrees) return yield* new GitFailed({ message: "Only the channel's owners can join or discard a worktree." })
        if (runtime.agentBusy(chat.id, agentId)) return yield* new GitFailed({ message: "Wait for this agent to finish." })
        const agent = yield* store.agent(agentId)
        return { chat, project, wt, agent }
      })
    // The folder the chat's agents and shells work in.
    const chatRoot = (id: string) => Effect.flatMap(chatFolder(id), (root) => (root === undefined ? notFound() : Effect.succeed(root)))
    // The servers of a chat's folder (terminals.ts), placed also by the chat's own shells and agent sessions.
    const chatServers = (chatId: string, root: string) =>
      Effect.promise(() => serversUnder(ownedBy(runtime, new Map([[chatId, root]])))).pipe(Effect.map((list) => list.map(({ root: _root, ...s }) => s)))
    // A turn with workspace checkpoints, its project and whether its changes were undone.
    const turnWithTrees = (id: string) =>
      Effect.gen(function* () {
        const row = yield* store.turnRow(id)
        if (!row?.treeBefore || !row.treeAfter) return undefined
        const chat = yield* store.chat(row.chatId)
        if (!chat?.projectId) return undefined
        const message = row.messageId ? (yield* store.messages(row.chatId)).find((m) => m.id === row.messageId) : undefined
        return { row, projectId: chat.projectId, before: row.treeBefore, after: row.treeAfter, revertedAt: message?.revertedAt ?? null }
      })
    return h
      .handle("list", () =>
        Effect.gen(function* () {
          const v = yield* seen
          const access = new Map((yield* store.chatAccessAll()).map((c) => [c.id, c]))
          return (yield* store.chats()).filter((c) => v.chat(access.get(c.id) ?? { projectId: c.projectId, ownerId: null, visibility: c.visibility, people: c.people }))
        })
      )
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          if (!(yield* projectOk(store, payload.projectId)) || !(yield* validAgents(store, payload.agentIds, payload.projectId))) return yield* notFound()
          // A channel may start with no agent (spec 030): it can't be sent to until one is added (runtime send refuses).
          const { people = [], ...input } = payload
          const directory = yield* People
          if (people.some((id) => !directory.exists(id))) return yield* notFound() // only the team's people (none besides you locally)
          // Private (only its creator sees it) unless it names other people: then shared with them (spec 030).
          return yield* store.createChat({ ...input, ownerId: (yield* Actor).id, people: people.map((personId) => ({ personId, role: "member" as const })) })
        })
      )
      .handle("people", ({ params, payload }) =>
        Effect.gen(function* () {
          const access = yield* store.chatAccess(params.id)
          const v = yield* seen
          if (!access || !v.chat(access)) return yield* notFound()
          if (!channelPolicy(access, (yield* Actor).id).mayEditPeople(payload.people)) return yield* new HttpApiError.Forbidden()
          const directory = yield* People
          if (payload.people.some((p) => !directory.exists(p.personId))) return yield* notFound()
          yield* store.setChatPeople(params.id, payload.people)
          return yield* found(store.chat(params.id))
        })
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat || (payload.agentIds && !(yield* validAgents(store, payload.agentIds, chat.projectId)))) return yield* notFound()
          if (payload.agentIds?.length === 0) return yield* new ChatNeedsAgentError()
          // Zorel talks to its own chat: it is never added to another chat's crew (out of reach, like any agent not offered).
          const zorelIds = new Set((yield* store.agents()).filter((a) => a.builtin === "zorel").map((a) => a.id))
          if (payload.agentIds?.some((id) => zorelIds.has(id) && !chat.agentIds.includes(id))) return yield* notFound()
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
      )
      // Spec 030: the channel's worktrees (its own folder, then each agent's) with their state against the base.
      .handle("worktrees", ({ params }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          const project = chat?.projectId ? yield* store.project(chat.projectId) : undefined
          if (!chat || !project?.path) return yield* notFound()
          const repo = project.path
          const own = chat.worktree ? [{ agentId: null, path: chat.worktree, branch: (yield* Effect.promise(() => Git.status(chat.worktree!))).branch ?? "" }] : []
          const agents = Object.entries(chat.agentWorktrees).map(([agentId, w]) => ({ agentId, path: w.path, branch: w.branch }))
          return yield* Effect.forEach([...own, ...agents], (w) => Effect.promise(() => Git.worktreeSummary(repo, w.path, w.branch).then((s) => ({ ...w, ...s }))), { concurrency: 4 })
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          // Its worktrees (its own and its agents', spec 016) go with it when nothing in them is uncommitted (else they
          // stay on disk, with their branches).
          const chat = yield* store.chat(params.id)
          const project = chat?.projectId ? yield* store.project(chat.projectId) : undefined
          const trees = chat && project?.path ? [...Object.values(chat.agentWorktrees).map((w) => w.path), ...(chat.worktree ? [chat.worktree] : [])] : []
          for (const dir of trees) {
            const removed = yield* Effect.promise(() => Git.removeWorktree(project!.path!, dir).catch(() => false))
            if (!removed) yield* Effect.logInfo("worktree kept: it has uncommitted changes", { chatId: params.id, worktree: dir })
          }
        }).pipe(
          Effect.andThen(store.removeChat(params.id)),
          Effect.andThen(runtime.release(params.id)), // its sessions and open streams end, nothing kept live for it (spec 011)
          Effect.tap(() =>
            Effect.sync(() => {
              rmSync(join(dataDir, "attachments", params.id), { recursive: true, force: true })
              for (const s of terminalsOf(params.id)) closeTerminal(s.id) // its shells end with it
            })
          )
        )
      )
      .handle("terminals", ({ params }) => Effect.flatMap(store.chat(params.id), (chat) => (chat ? Effect.promise(() => listProcs().then((procs) => terminalsOf(chat.id, procs))) : notFound())))
      .handle("runs", ({ params }) => Effect.flatMap(store.chat(params.id), (chat) => (chat ? store.runsOf(chat.id) : notFound())))
      .handle("closeTerminal", ({ params }) =>
        Effect.sync(() => {
          if (terminalsOf(params.id).some((s) => s.id === params.terminal)) closeTerminal(params.terminal)
        })
      )
      .handle("git", ({ params }) => Effect.flatMap(chatRoot(params.id), (root) => Effect.promise(() => Git.status(root))))
      // The chat's model drafts the message from the diff (commit) or the commits ahead of the default branch (PR).
      .handle("gitDraft", ({ params, payload }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          const chat = (yield* store.chat(params.id))!
          const prompt = yield* gitTry(() => (payload.kind === "commit" ? Git.commitDraftPrompt(root) : Git.prDraftPrompt(root)))
          const answer = yield* ask(chat.model, prompt).pipe(Effect.provide(services))
          if (answer.error || !answer.text.trim()) return yield* new GitFailed({ message: answer.error ?? "The model gave no answer." })
          if (payload.kind === "pr") return Git.parsePrDraft(answer.text)
          const [title = "", ...rest] = Git.cleanMessage(answer.text).split("\n")
          return { title, body: rest.join("\n").trim() }
        })
      )
      .handle("gitCommit", ({ params, payload }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          const sha = yield* gitTry(() => Git.commit(root, payload.message))
          yield* gitAudit(params.id, Actions.gitCommitted, { commit: sha, message: payload.message.split("\n")[0] })
          return { sha }
        })
      )
      .handle("gitPush", ({ params }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          yield* gitTry(() => Git.push(root))
          yield* gitAudit(params.id, Actions.gitPushed, {})
        })
      )
      .handle("gitPr", ({ params, payload }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          const url = yield* gitTry(() => Git.createPr(root, payload.title, payload.body))
          yield* gitAudit(params.id, Actions.gitPrCreated, { url, title: payload.title })
          return { url }
        })
      )
      .handle("gitBranch", ({ params, payload }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          yield* gitTry(() => Git.switchToNewBranch(root, payload.name))
          yield* gitAudit(params.id, Actions.gitBranched, { branch: payload.name })
        })
      )
      .handle("gitBranches", ({ params }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          return yield* gitTry(() => Git.branches(root))
        })
      )
      .handle("gitCheckout", ({ params, payload }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          yield* gitTry(() => Git.checkout(root, payload.name))
        })
      )
      .handle("gitCommitFiles", ({ params }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          return yield* gitTry(() => Git.commitFiles(root, params.sha))
        })
      )
      // The chat moves to a new worktree of its project, on a new branch from where the project is now. The next turn
      // opens its engine session there (the session key carries the folder).
      .handle("enterWorktree", ({ params, payload }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat) return yield* notFound()
          const project = chat.projectId ? yield* store.project(chat.projectId) : undefined
          if (!project?.path) return yield* new GitFailed({ message: "Only a chat in a project with a folder can have a worktree." })
          if (chat.worktree) return yield* new GitFailed({ message: "This chat already works in a worktree." })
          if (runtime.busy(chat.id)) return yield* new GitFailed({ message: "Wait for the turn to finish." })
          const dir = join(dataDir, "worktrees", project.id, chat.id)
          const branch = payload.branch ?? Git.branchFor(chat.title, chat.id)
          yield* gitTry(() => Git.addWorktree(project.path!, dir, branch))
          yield* store.setWorktree(chat.id, dir)
          yield* gitAudit(chat.id, Actions.gitBranched, { branch, worktree: dir })
        })
      )
      // Back to the project folder. The worktree goes only when nothing in it is uncommitted; its branch stays.
      .handle("leaveWorktree", ({ params }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat) return yield* notFound()
          if (!chat.worktree) return
          if (runtime.busy(chat.id)) return yield* new GitFailed({ message: "Wait for the turn to finish." })
          const project = chat.projectId ? yield* store.project(chat.projectId) : undefined
          const removed = project?.path ? yield* gitTry(() => Git.removeWorktree(project.path!, chat.worktree!)) : true
          if (!removed) return yield* new GitFailed({ message: "The worktree has uncommitted changes: commit them (or discard them) first." })
          yield* store.setWorktree(chat.id, null)
        })
      )
      // An agent's own worktree (spec 016) into the chat's folder: its uncommitted work committed on its branch, then
      // merged; a conflict leaves the folder as it was and says so. Not while that agent is at work in the chat.
      .handle("mergeAgentWorktree", ({ params }) =>
        Effect.gen(function* () {
          const { chat, project, wt, agent } = yield* agentWorktree(params.id, params.agentId)
          const into = projectFor(chat, project)!.path!
          yield* gitTry(() => Git.mergeWorktree(into, wt.path, wt.branch, `Work by ${agent?.name ?? "an agent"} in "${chat.title}"`))
          yield* store.setAgentWorktree(chat.id, params.agentId, null)
          yield* gitAudit(chat.id, Actions.gitMerged, { branch: wt.branch, agent: agent?.name ?? params.agentId })
        })
      )
      .handle("discardAgentWorktree", ({ params }) =>
        Effect.gen(function* () {
          const { chat, project, wt, agent } = yield* agentWorktree(params.id, params.agentId)
          yield* gitTry(() => Git.discardWorktree(projectFor(chat, project)!.path!, wt.path, wt.branch))
          yield* store.setAgentWorktree(chat.id, params.agentId, null)
          yield* gitAudit(chat.id, Actions.gitDiscarded, { branch: wt.branch, agent: agent?.name ?? params.agentId })
        })
      )
      .handle("rewind", ({ params, payload }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat) return yield* notFound()
          if (runtime.busy(chat.id)) return yield* new HttpApiError.Conflict()
          const all = yield* store.messages(chat.id)
          const cut = all.find((m) => m.id === payload.messageId && m.role === "user")
          if (!cut) return yield* notFound()
          const later = all.filter((m) => m.at >= cut.at)
          // Files first (newest turn first), so a conflict leaves the conversation untouched.
          if (payload.files) {
            const project = chat.projectId ? yield* store.project(chat.projectId) : undefined
            for (const m of later.filter((x) => x.turnId && x.changes.length && !x.revertedAt).reverse()) {
              const t = yield* turnWithTrees(m.turnId!)
              if (!t || !project) continue
              const { conflicts } = yield* workspace.restore(projectFor(chat, project)!, t.before, t.after)
              if (conflicts.length) return yield* new UndoConflict({ files: conflicts })
              yield* store.markReverted(t.row.id)
            }
          }
          yield* store.deleteMessagesFrom(chat.id, cut.at)
          if (chat.summaryUntil >= cut.at) yield* store.setSummary(chat.id, "", 0) // the summary covered what went
          yield* runtime.forget(chat.id)
          return { text: cut.text }
        })
      )
      .handle("search", ({ query }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const access = new Map((yield* store.chatAccessAll()).map((c) => [c.id, c]))
          const rows = (yield* store.searchMessages(query.q.trim())).filter((m) => { const c = access.get(m.chatId); return !!c && v.chat(c) })
          return rows.map((m) => ({ chatId: m.chatId, messageId: m.id, at: m.at, snippet: snippet(m.text, query.q.trim()) }))
        })
      )
      .handle("scripts", ({ params }) => Effect.map(chatRoot(params.id), scriptsOf))
      .handle("preview", ({ params, payload }) =>
        runtime.preview(params.id, payload).pipe(
          Effect.mapError(() => new HttpApiError.NotFound()),
          Effect.flatMap((r) => ("error" in r ? Effect.fail(new PreviewFailed({ message: r.error })) : Effect.succeed(r)))
        )
      )
      .handle("servers", ({ params }) => Effect.flatMap(chatRoot(params.id), (root) => chatServers(params.id, root)))
      // Stops a server of that list (SIGTERM); a pid outside it is not found.
      .handle("stopServer", ({ params }) =>
        Effect.flatMap(chatRoot(params.id), (root) =>
          Effect.flatMap(chatServers(params.id, root), (list) => (list.some((s) => s.pid === params.pid) ? Effect.sync(() => void process.kill(params.pid, "SIGTERM")) : notFound()))
        )
      )
      // A path printed in the terminal, opened in the computer's default app; only files inside the chat's folder.
      .handle("openFile", ({ params, payload }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat) return yield* notFound()
          const root = yield* chatRoot(chat.id)
          const file = yield* Effect.try(() => inside(root, payload.path)).pipe(Effect.mapError(() => new HttpApiError.BadRequest()))
          if (!existsSync(file)) return yield* new HttpApiError.BadRequest()
          yield* Effect.sync(() => Bun.spawn(osCommand("open", file), { stdout: "ignore", stderr: "ignore", windowsHide: true } as never))
        })
      )
      .handle("readFile", ({ params, query }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          return yield* Effect.try(() => readText(root, query.path)).pipe(Effect.mapError(() => new HttpApiError.BadRequest()))
        })
      )
      // Find in files: the files the tree lists (the chat's folder, .gitignore respected), searched as text.
      .handle("findInFiles", ({ params, query }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat) return yield* notFound()
          const project = projectFor(chat, chat.projectId ? yield* store.project(chat.projectId) : undefined)
          const pattern = yield* Effect.try(() => findPattern({ text: query.text, caseSensitive: !!query.caseSensitive, wholeWord: !!query.wholeWord, regex: !!query.regex })).pipe(
            Effect.mapError(() => new HttpApiError.BadRequest())
          )
          const listed = project ? yield* workspace.files(project, null) : []
          const root = workspace.cwdOf(chat.id, project)
          const paths = listed.filter((f) => f.status !== "deleted").map((f) => f.path)
          // Interrupted (the client cancelled or went away): the signal stops the walk at the next file.
          return yield* Effect.promise((signal) => findIn(root, paths, pattern, globsOf(query.include), globsOf(query.exclude), signal))
        })
      )
      // The Files panel's editor: saves a file it opened (inside the chat's folder, text, within the view limit).
      .handle("writeFile", ({ params, payload }) =>
        Effect.gen(function* () {
          const root = yield* chatRoot(params.id)
          return yield* Effect.try(() => writeText(root, payload.path, payload.contents)).pipe(
            Effect.tapError((e) => Effect.logWarning("file save failed", String(e))),
            Effect.mapError(() => new HttpApiError.BadRequest())
          )
        })
      )
      // The Files panel (fs-ops.ts): each op checks its paths stay inside the chat's folder.
      .handle("fs", ({ params, payload: p }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat) return yield* notFound()
          const root = yield* chatRoot(chat.id)
          const trashDir = join(dataDir, "trash")
          return yield* Effect.try(() => {
            const need = <T>(v: T | undefined): T => {
              if (v === undefined || v === "") throw new FsError("missing")
              return v
            }
            if (p.op === "create") createFile(root, need(p.path))
            else if (p.op === "rename") renamePath(root, need(p.path), need(p.to))
            else if (p.op === "move") moveInto(root, need(p.paths), p.to ?? "")
            else if (p.op === "delete") return { trashId: trash(root, need(p.paths), trashDir) }
            else if (p.op === "restore") restore(root, need(p.id), trashDir)
            else Bun.spawn(osCommand(p.op, inside(root, need(p.path))), { stdout: "ignore", stderr: "ignore", windowsHide: true } as never)
            return { trashId: null }
          }).pipe(Effect.tapError((e) => Effect.logWarning("files op failed", p.op, String(e))), Effect.mapError(() => new HttpApiError.BadRequest()))
        })
      )
      .handle("reorder", ({ payload }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const shown = new Set((yield* store.chatAccessAll()).filter((c) => v.chat(c)).map((c) => c.id))
          return yield* store.reorderChats(payload.projectId, payload.ids.filter((id) => shown.has(id))) // only what the person sees
        })
      )
      .handle("messages", ({ params }) => store.messages(params.id))
      // The slash commands of the chat's engine, read in the folder the agents work in (Claude Code only).
      .handle("commands", ({ params }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat) return yield* notFound()
          if (splitModel(chat.model).provider !== "claude-cli") return []
          const project = chat.projectId ? yield* store.project(chat.projectId) : undefined
          const account = yield* store.account(chat.accountId ?? "claude-default")
          return yield* Effect.promise(() => claudeCommands(account?.home ?? undefined, workspace.cwdOf(chat.id, projectFor(chat, project))))
        })
      )
      // The next turn as the lead would get it, measured part by part.
      .handle("context", ({ params }) =>
        Effect.gen(function* () {
          const chat = yield* store.chat(params.id)
          if (!chat) return yield* notFound()
          const lead = chat.agentIds[0] ? yield* store.agent(chat.agentIds[0]) : undefined
          const turn = yield* prepare(store, chat, lead, chat.model, dataDir, undefined)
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
      )
      .handle("consolidate", ({ params }) =>
        consolidate(params.id, "all", (saved) => runtime.remembered(params.id, saved)).pipe(
          Effect.provide(services),
          Effect.catchTags({ NotFound: () => notFound(), Busy: () => Effect.fail(new HttpApiError.Conflict()) })
        )
      )
      .handle("diff", ({ params }) =>
        Effect.gen(function* () {
          const t = yield* turnWithTrees(params.id)
          if (!t) return yield* notFound()
          return { turnId: t.row.id, files: yield* workspace.diff(t.projectId, t.before, t.after), revertedAt: t.revertedAt }
        })
      )
      .handle("trace", ({ params }) =>
        Effect.gen(function* () {
          const row = yield* store.turnRow(params.id)
          if (!row) return yield* notFound()
          // The round it belongs to: the one it answered in, or the one it opened; else the turn alone.
          const round = row.roundOf ?? (row.roundState ? row.id : null)
          const rows = round ? yield* store.roundTurns(round) : [row]
          const ids = rows.map((r) => r.id)
          const [calls, steps] = yield* Effect.all([store.modelCallsOf(ids), store.stepsOf(ids)])
          return buildTrace(row.id, rows, calls, steps, Date.now())
        })
      )
      .handle("undo", ({ params }) =>
        Effect.gen(function* () {
          const t = yield* turnWithTrees(params.id)
          const project = t && (yield* store.project(t.projectId))
          if (!t || !project) return yield* notFound()
          // In the folder the chat works in now (its worktree, if it has one).
          const chat = yield* store.chat(t.row.chatId)
          const { conflicts } = yield* workspace.restore((chat ? projectFor(chat, project) : project)!, t.before, t.after)
          if (conflicts.length) return yield* new UndoConflict({ files: conflicts })
          yield* store.markReverted(t.row.id)
          const files = yield* workspace.diff(t.projectId, t.before, t.after)
          yield* audit.record(Actions.turnUndone, { target: { id: t.row.id, name: (yield* store.chat(t.row.chatId))?.title ?? project.name }, before: { files: files.map((f) => f.path) } })
          return { turnId: t.row.id, files: yield* workspace.diff(t.projectId, t.before, t.after), revertedAt: Date.now() }
        })
      )
  })
)
