import { buildTrace } from "#server/runtime/trace"
import { teamOf } from "#server/runtime/trace-team"
import { UndoConflict } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiError } from "effect/http-api"
import { projectFor } from "#server/memory/chat"
import { Store } from "../db"
import { Actions, Audit } from "#server/access/audit"
import { Runtime } from "../runtime"
import { notFound, seen } from "./route-helpers"
import { Workspace } from "#server/workspace/workspace"
import { chatHandlers } from "./shared"

// A chat's turns: their diff, trace and undo, and rewinding the conversation to a message.
export const ChatTurns = Effect.gen(function* () {
  const store = yield* Store
  const workspace = yield* Workspace
  const audit = yield* Audit
  const runtime = yield* Runtime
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
  // Undoing and rewinding write files, then what the chat says of them: never one without the other (left halfway, the
  // files would be back but the turn not marked, and a second undo would refuse them as changed since).
  return chatHandlers({
    rewind: ({ params, payload }) =>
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
      }).pipe(Effect.uninterruptible)
    ,
    diff: ({ params }) =>
      Effect.gen(function* () {
        const t = yield* turnWithTrees(params.id)
        if (!t) return yield* notFound()
        return { turnId: t.row.id, files: yield* workspace.diff(t.projectId, t.before, t.after), revertedAt: t.revertedAt }
      })
    ,
    trace: ({ params }) =>
      Effect.gen(function* () {
        const row = yield* store.turnRow(params.id)
        if (!row) return yield* notFound()
        const at = Date.now()
        const scope = yield* seen
        const team = yield* teamOf(store, row, (id) => Effect.map(store.chatAccess(id), (c) => !!c && scope.chat(c)), at)
        // No team: the round it belongs to (the one it answered in, or the one it opened); else the turn alone.
        const round = row.roundOf ?? (row.roundState ? row.id : null)
        const rows = team?.turns ?? (round ? yield* store.roundTurns(round) : [row])
        const ids = rows.map((r) => r.id)
        const [calls, steps] = yield* Effect.all([store.modelCallsOf(ids), store.stepsOf(ids)])
        return buildTrace(row.id, rows, calls, steps, at, team)
      })
    ,
    undo: ({ params }) =>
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
      }).pipe(Effect.uninterruptible)
    ,
  })
})
