// The parts of one work (spec 060): tasks that edit the same project at the same time each get a copy, and the server
// joins what each one did into the project folder, without a commit. No model decides anything here; when two parts
// changed the same place, the agent that made the second one settles it in its copy.
import type { AgentWorktree, Chat, FileChange, Project } from "@zorel/contracts"
import { Effect, Semaphore } from "effect"
import { Actions } from "#server/access/audit"
import { MAX_CHAIN_TURNS } from "./chain-plan"
import { listsChanged, tasksChanged } from "#server/lib/changes"
import { members } from "#server/memory/chat"
import type { PartJoined, RuntimeCore } from "./core"
import { ev, quietly } from "./policy"

const LISTED = 10
const list = (paths: ReadonlyArray<string>) => `${paths.slice(0, LISTED).join(", ")}${paths.length > LISTED ? ` and ${paths.length - LISTED} more` : ""}`
const NOTHING: PartJoined = { state: "none", said: "" }

export const makeParts = (rt: RuntimeCore) => {
  const { store, git, workspace, writers, running } = rt
  // Per project, one at a time: giving a turn its folder and joining a copy, so neither moves files under the other.
  const locks = new Map<string, Semaphore.Semaphore>()
  const inProject: RuntimeCore["inProject"] = (projectId, work) => {
    const lock = locks.get(projectId) ?? Semaphore.makeUnsafe(1)
    locks.set(projectId, lock)
    return lock.withPermits(1)(work)
  }

  const setCopy = (chatId: string, agentId: string, copy: AgentWorktree | null) =>
    Effect.andThen(Effect.andThen(store.setAgentWorktree(chatId, agentId, copy), listsChanged("chats")), rt.publish(chatId, copy ? ev("worktree", { agentId, worktree: copy }) : ev("worktree-removed", { agentId })))
  // Someone of the same work edits the project folder: the asker's chat, or another of its tasks.
  const editing = (chat: Chat, folder: string) => [...writers.values()].some((w) => w.folder === folder && (w.chatId === chat.id || w.chatId === chat.parentId || (w.parentId !== null && w.parentId === chat.parentId)))

  // The agent settles its part's conflicts in its own chat. A task that had already reported opens again, so whoever asked
  // hears from it once more. False: out of turns, or the agent left.
  const handBack = (chat: Chat, agentId: string, files: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      const agent = (yield* members(store, chat)).find((a) => a.id === agentId)
      if (!agent || (yield* store.chainOf(chat.id)).spent >= MAX_CHAIN_TURNS) return false
      const task = yield* store.taskOfChat(chat.id)
      if (task && chat.parentId && (yield* store.hasReported(chat.id))) yield* Effect.andThen(store.reopenTask(task.id, chat.id, chat.parentId), tasksChanged)
      const outside = (yield* store.outsideIds(chat.id)).size > 0
      const text = `Your changes and the project's touch the same places, so they weren't joined: ${list(files)}. Your copy now has the project's files as they are, with your changes over them and the conflicts marked (<<<<<<< project, then >>>>>>> copy; a file deleted on one side or a binary one has no marks). Settle each one keeping what both sides meant, remove the marks, check that it works, and end with your result again, with its Status line (a review: its Verdict line).`
      const promptId = yield* rt.addUserMessage(chat.id, text, undefined, outside)
      yield* rt.callBack(chat, agent, { model: chat.model, accountId: chat.accountId, promptId, outside }, task?.id ?? chat.id)
      return true
    })

  const joinOne = (chat: Chat, project: Project & { readonly path: string }, agentId: string, copy: AgentWorktree): Effect.Effect<PartJoined> =>
    Effect.gen(function* () {
      const { ready: _ready, ...kept } = copy
      if (editing(chat, project.path)) {
        yield* setCopy(chat.id, agentId, { ...kept, ready: true })
        return { state: "later", said: "Its changes are in a copy and join the project as soon as nobody of this work is editing there." }
      }
      const joined = yield* workspace.joinCopy(project, copy.path, copy.base!).pipe(
        Effect.catch((e) => Effect.as(Effect.logWarning("a part was not joined", { chatId: chat.id, agentId, error: e.message }), undefined))
      )
      if (!joined || "marks" in joined) {
        yield* setCopy(chat.id, agentId, kept)
        return { state: "kept", said: joined ? `Not joined into the project: its copy still has conflict marks in ${list(joined.marks)}.` : "Not joined into the project: its changes are still in its copy." }
      }
      if ("conflicts" in joined) {
        yield* setCopy(chat.id, agentId, { ...kept, base: joined.base })
        if (yield* handBack(chat, agentId, joined.conflicts)) return { state: "back", said: "" }
        return { state: "kept", said: `Not joined into the project: it conflicts in ${list(joined.conflicts)}. The conflicts are marked in its copy.` }
      }
      yield* git.discardWorktree(project.path, copy.path, copy.branch).pipe(Effect.catch((e) => Effect.logWarning("joined copy not removed", { chatId: chat.id, agentId, error: String(e) })))
      yield* setCopy(chat.id, agentId, null)
      if (!joined.changes.length) return NOTHING
      yield* rt.audit.record(Actions.gitMerged, { target: { id: project.id, name: project.name }, after: { branch: copy.branch, files: joined.changes.length }, actor: { type: "agent" as const, id: agentId } })
      return { state: "joined", said: `Joined into the project, not committed: ${list(joined.changes.map((c: FileChange) => c.path))}.` }
    })

  // The task's chat went quiet: what its agents did in their copies joins the project.
  const joinPart: RuntimeCore["joinPart"] = (chatId) =>
    Effect.gen(function* () {
      const projectId = (yield* store.chat(chatId))?.projectId
      if (!projectId) return NOTHING
      return yield* inProject(
        projectId,
        Effect.gen(function* () {
          const [chat, project] = [yield* store.chat(chatId), yield* store.project(projectId)]
          if (!chat || !project?.path) return NOTHING
          const said: PartJoined[] = []
          for (const [agentId, copy] of Object.entries(chat.agentWorktrees)) {
            if (copy.base === undefined || [...writers.values()].some((w) => w.folder === copy.path)) continue
            said.push(yield* joinOne(chat, { ...project, path: project.path }, agentId, copy))
          }
          const state = (["back", "kept", "later", "joined"] as const).find((s) => said.some((p) => p.state === s)) ?? ("none" as const)
          return { state, said: said.map((p) => p.said).filter(Boolean).join(" ") }
        })
      )
    })
  // A turn stopped editing (or Zorel started): the parts that waited for the folder join now.
  const joinReady = Effect.gen(function* () {
    for (const chatId of yield* store.chatsWithReadyParts()) if (!running.get(chatId)?.size) yield* joinPart(chatId).pipe(quietly("joining a part", chatId))
  })
  return { inProject, joinPart, joinReady }
}
