import { GitFailed } from "@zorel/contracts"
import { Effect } from "effect"
import { join } from "node:path"
import { ask, projectFor } from "#server/memory/chat"
import { DataDir } from "#server/storage/data-dir"
import { branchFor, cleanMessage, Git, parsePrDraft } from "#server/git/git"
import { Store } from "../db"
import { makeGitHub } from "#server/git/github"
import type { Engines } from "../engines"
import { channelPolicy } from "#server/access/visibility"
import { Actor } from "#server/access/access"
import { Actions, Audit } from "#server/access/audit"
import { Runtime } from "../runtime"
import { notFound } from "./route-helpers"
import { staysRunning } from "#server/lib/scoped-run"
import { chatHandlers, chatRoot } from "./shared"

// The chat's git: status, drafts, commits, branches, PRs and its worktrees (its own and its agents').
export const ChatGit = Effect.gen(function* () {
  const store = yield* Store
  const dataDir = yield* DataDir
  const audit = yield* Audit
  const services = yield* Effect.context<Store | Engines | DataDir>()
  const runtime = yield* Runtime
  const git = yield* Git
  const github = yield* makeGitHub
  const projectOf = (chatId: string) => Effect.map(store.chat(chatId), (chat) => chat?.projectId ?? null)
  const signIn = (chatId: string, root: string) => Effect.flatMap(projectOf(chatId), (project) => github.signIn(project, git.origin(root)))
  // What changes a repository goes on when the screen that asked closes: never half a merge, or a worktree gone and still on record.
  const stays = yield* staysRunning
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
    git: ({ params }) => Effect.flatMap(chatRoot(params.id), (root) => Effect.flatMap(signIn(params.id, root), (env) => Effect.orDie(git.status(root, env)))),
    gitDiff: ({ params }) => Effect.flatMap(chatRoot(params.id), git.uncommitted),
    // The chat's model drafts the message from the diff (commit) or the commits ahead of the default branch (PR).
    gitDraft: ({ params, payload }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        const chat = (yield* store.chat(params.id))!
        const prompt = yield* (payload.kind === "commit" ? git.commitDraftPrompt(root) : git.prDraftPrompt(root))
        const answer = yield* ask(chat.model, prompt).pipe(Effect.provide(services))
        if (answer.error || !answer.text.trim()) return yield* new GitFailed({ message: answer.error ?? "The model gave no answer." })
        if (payload.kind === "pr") return parsePrDraft(answer.text)
        const [title = "", ...rest] = cleanMessage(answer.text).split("\n")
        return { title, body: rest.join("\n").trim() }
      })
    ,
    gitCommit: ({ params, payload }) =>
      stays(Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        const sha = yield* git.commit(root, payload.message)
        yield* gitAudit(params.id, Actions.gitCommitted, { commit: sha, message: payload.message.split("\n")[0] })
        return { sha }
      }))
    ,
    gitPush: ({ params }) =>
      stays(Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        yield* github.as(yield* projectOf(params.id), git.origin(root), (env) => git.push(root, env))
        yield* gitAudit(params.id, Actions.gitPushed, {})
      }))
    ,
    gitPr: ({ params, payload }) =>
      stays(Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        const url = yield* github.as(yield* projectOf(params.id), git.origin(root), (env) => git.createPr(root, payload.title, payload.body, env))
        yield* gitAudit(params.id, Actions.gitPrCreated, { url, title: payload.title })
        return { url }
      }))
    ,
    gitBranch: ({ params, payload }) =>
      stays(Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        yield* git.switchToNewBranch(root, payload.name)
        yield* gitAudit(params.id, Actions.gitBranched, { branch: payload.name })
      }))
    ,
    gitBranches: ({ params }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        return yield* git.branches(root)
      })
    ,
    gitCheckout: ({ params, payload }) =>
      stays(Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        yield* git.checkout(root, payload.name)
      }))
    ,
    gitCommitFiles: ({ params }) =>
      Effect.gen(function* () {
        const root = yield* chatRoot(params.id)
        return yield* git.commitFiles(root, params.sha)
      })
    ,
    // The chat moves to a new worktree of its project, on a new branch from where the project is now. The next turn
    // opens its engine session there (the session key carries the folder).
    enterWorktree: ({ params, payload }) =>
      stays(Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        if (!chat) return yield* notFound()
        const project = chat.projectId ? yield* store.project(chat.projectId) : undefined
        if (!project?.path) return yield* new GitFailed({ message: "Only a chat in a project with a folder can have a worktree." })
        if (chat.worktree) return yield* new GitFailed({ message: "This chat already works in a worktree." })
        if (runtime.busy(chat.id)) return yield* new GitFailed({ message: "Wait for the turn to finish." })
        const dir = join(dataDir, "worktrees", project.id, chat.id)
        const branch = payload.branch ?? branchFor(chat.title, chat.id)
        yield* git.addWorktree(project.path!, dir, branch)
        yield* store.setWorktree(chat.id, dir)
        yield* gitAudit(chat.id, Actions.gitBranched, { branch, worktree: dir })
      }))
    ,
    // Back to the project folder. The worktree goes only when nothing in it would be lost; its branch stays.
    leaveWorktree: ({ params }) =>
      stays(Effect.gen(function* () {
        const chat = yield* store.chat(params.id)
        if (!chat) return yield* notFound()
        if (!chat.worktree) return
        if (runtime.busy(chat.id)) return yield* new GitFailed({ message: "Wait for the turn to finish." })
        const project = chat.projectId ? yield* store.project(chat.projectId) : undefined
        const removed = project?.path ? yield* git.removeWorktree(project.path!, chat.worktree!) : true
        if (!removed) return yield* new GitFailed({ message: "The worktree has changes that aren't committed, or files git ignores (like a .env) that the project folder doesn't have: commit, move or delete them first." })
        yield* store.setWorktree(chat.id, null)
      }))
    ,
    // An agent's own worktree (spec 016) into the chat's folder: its uncommitted work committed on its branch, then
    // merged; a conflict leaves the folder as it was and says so. Not while that agent is at work in the chat.
    mergeAgentWorktree: ({ params }) =>
      stays(Effect.gen(function* () {
        const { chat, project, wt, agent } = yield* agentWorktree(params.id, params.agentId)
        // A task's copy (spec 060) joins as the server joins it: no commit, and its agent settles a conflict.
        if (wt.base !== undefined) {
          const part = yield* runtime.joinPart(chat.id)
          return yield* part.state === "kept" ? new GitFailed({ message: part.said }) : Effect.void
        }
        const into = projectFor(chat, project)!.path!
        yield* git.mergeWorktree(into, wt.path, wt.branch, `Work by ${agent?.name ?? "an agent"} in "${chat.title}"`)
        yield* store.setAgentWorktree(chat.id, params.agentId, null)
        yield* gitAudit(chat.id, Actions.gitMerged, { branch: wt.branch, agent: agent?.name ?? params.agentId })
      }))
    ,
    discardAgentWorktree: ({ params }) =>
      stays(Effect.gen(function* () {
        const { chat, project, wt, agent } = yield* agentWorktree(params.id, params.agentId)
        yield* git.discardWorktree(projectFor(chat, project)!.path!, wt.path, wt.branch)
        yield* store.setAgentWorktree(chat.id, params.agentId, null)
        yield* gitAudit(chat.id, Actions.gitDiscarded, { branch: wt.branch, agent: agent?.name ?? params.agentId })
      }))
    ,
  })
})
