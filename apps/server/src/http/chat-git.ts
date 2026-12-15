import { GitFailed } from "@zorel/contracts"
import { Effect } from "effect"
import { join } from "node:path"
import { ask, DataDir, projectFor } from "../chat.ts"
import * as Git from "../git.ts"
import { Store } from "../db.ts"
import type { Engines } from "../engines.ts"
import { channelPolicy } from "../visibility.ts"
import { Actor } from "../access.ts"
import { Actions, Audit } from "../audit.ts"
import { Runtime } from "../runtime.ts"
import { notFound } from "../route-helpers.ts"
import { chatHandlers, chatRoot } from "./shared.ts"

// The chat's git: status, drafts, commits, branches, PRs and its worktrees (its own and its agents').
export const ChatGit = Effect.gen(function* () {
  const store = yield* Store
  const dataDir = yield* DataDir
  const audit = yield* Audit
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
  return chatHandlers({
    git: ({ params }) => Effect.flatMap(chatRoot(params.id), (root) => Effect.promise(() => Git.status(root))),
    // The chat's model drafts the message from the diff (commit) or the commits ahead of the default branch (PR).
    gitDraft: ({ params, payload }) =>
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
    ,
    gitCommit: ({ params, payload }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        const sha = yield* gitTry(() => Git.commit(root, payload.message))
        yield* gitAudit(params.id, Actions.gitCommitted, { commit: sha, message: payload.message.split("\n")[0] })
        return { sha }
      })
    ,
    gitPush: ({ params }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        yield* gitTry(() => Git.push(root))
        yield* gitAudit(params.id, Actions.gitPushed, {})
      })
    ,
    gitPr: ({ params, payload }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        const url = yield* gitTry(() => Git.createPr(root, payload.title, payload.body))
        yield* gitAudit(params.id, Actions.gitPrCreated, { url, title: payload.title })
        return { url }
      })
    ,
    gitBranch: ({ params, payload }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        yield* gitTry(() => Git.switchToNewBranch(root, payload.name))
        yield* gitAudit(params.id, Actions.gitBranched, { branch: payload.name })
      })
    ,
    gitBranches: ({ params }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        return yield* gitTry(() => Git.branches(root))
      })
    ,
    gitCheckout: ({ params, payload }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        yield* gitTry(() => Git.checkout(root, payload.name))
      })
    ,
    gitCommitFiles: ({ params }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        return yield* gitTry(() => Git.commitFiles(root, params.sha))
      })
    ,
    // The chat moves to a new worktree of its project, on a new branch from where the project is now. The next turn
    // opens its engine session there (the session key carries the folder).
    enterWorktree: ({ params, payload }) =>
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
    ,
    // Back to the project folder. The worktree goes only when nothing in it is uncommitted; its branch stays.
    leaveWorktree: ({ params }) =>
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
    ,
    // An agent's own worktree (spec 016) into the chat's folder: its uncommitted work committed on its branch, then
    // merged; a conflict leaves the folder as it was and says so. Not while that agent is at work in the chat.
    mergeAgentWorktree: ({ params }) =>
      Effect.gen(function* () {
        const { chat, project, wt, agent } = yield* agentWorktree(params.id, params.agentId)
        const into = projectFor(chat, project)!.path!
        yield* gitTry(() => Git.mergeWorktree(into, wt.path, wt.branch, `Work by ${agent?.name ?? "an agent"} in "${chat.title}"`))
        yield* store.setAgentWorktree(chat.id, params.agentId, null)
        yield* gitAudit(chat.id, Actions.gitMerged, { branch: wt.branch, agent: agent?.name ?? params.agentId })
      })
    ,
    discardAgentWorktree: ({ params }) =>
      Effect.gen(function* () {
        const { chat, project, wt, agent } = yield* agentWorktree(params.id, params.agentId)
        yield* gitTry(() => Git.discardWorktree(projectFor(chat, project)!.path!, wt.path, wt.branch))
        yield* store.setAgentWorktree(chat.id, params.agentId, null)
        yield* gitAudit(chat.id, Actions.gitDiscarded, { branch: wt.branch, agent: agent?.name ?? params.agentId })
      })
    ,
  })
})
