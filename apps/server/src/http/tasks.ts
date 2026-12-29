import { Api, type DiaryEntry, type Wait } from "@zorel/contracts"
import { tasksChanged } from "#server/lib/changes"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Store } from "../db"
import { Actor } from "#server/access/access"
import { Runtime } from "../runtime"
import { DIARY_MS, DIARY_SOURCE } from "../runtime/watch"
import { crewIds, notFound, projectOk, seen } from "./route-helpers"

const shown = ({ id, chatId, agentId, command, why, until = null, state, exitCode, startedAt, endedAt }: Wait): Wait => ({ id, chatId, agentId, command, why, until, state, exitCode, startedAt, endedAt })

// Tasks (spec 027): the ones whose chat the person sees. Closing or reopening is the person's own choice; no turn stops.
// Deleting one stops its work: nothing would show it any more.
export const TasksGroup = HttpApiBuilder.group(Api, "tasks", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    return h
      .handle("list", ({ query }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const hidden = (yield* store.chatAccessAll()).filter((c) => !v.chat(c)).map((c) => c.id)
          return yield* store.tasks({ open: query.open !== "0", projectId: query.project, chatId: query.chat, before: query.before, limit: query.limit ?? 50, hidden })
        })
      )
      .handle("ofRequests", ({ params }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const access = yield* store.chatAccess(params.id)
          if (!access || !v.chat(access)) return yield* notFound()
          return yield* store.requestTasks(params.id)
        })
      )
      .handle("waits", ({ params }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const access = yield* store.chatAccess(params.id)
          if (!access || !v.chat(access)) return yield* notFound()
          return (yield* store.waitsOf(params.id)).map(shown)
        })
      )
      .handle("runningWaits", () =>
        Effect.gen(function* () {
          const v = yield* seen
          const open = new Set((yield* store.chatAccessAll()).filter(v.chat).map((c) => c.id))
          return (yield* store.openWaits()).filter((w) => w.state === "running" && open.has(w.chatId)).map(shown)
        })
      )
      .handle("waitOutput", ({ params, query }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const [access, w] = [yield* store.chatAccess(params.id), yield* store.wait(params.wait)]
          if (!access || !v.chat(access) || w?.chatId !== params.id) return yield* notFound()
          return yield* runtime.waitTail(w.id, query.after)
        })
      )
      .handle("stopWait", ({ params }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const [access, w] = [yield* store.chatAccess(params.id), yield* store.wait(params.wait)]
          if (!access || !v.chat(access) || w?.chatId !== params.id) return yield* notFound()
          yield* runtime.stopWait(w.id)
        })
      )
      .handle("diary", () =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          const v = yield* seen
          const open = new Set((yield* store.chatAccessAll()).filter(v.chat).map((c) => c.id))
          const kept = (yield* store.signalsOf(me, Date.now() - DIARY_MS)).filter((s) => s.source === DIARY_SOURCE && open.has(String(s.payload.chatId)))
          return kept.reverse().map((s) => ({ id: s.id, at: s.at, kind: s.kind, ...(s.payload as Pick<DiaryEntry, "chatId" | "agentId" | "reason" | "next" | "needsYou">) }))
        })
      )
      .handle("update", ({ params, payload }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const task = yield* store.task(params.id)
          const access = task ? yield* store.chatAccess(task.chatId) : undefined
          if (!task || !access || !v.chat(access)) return yield* notFound()
          yield* store.setTaskClosed(task.id, payload.closed)
          return (yield* store.task(task.id))!
        })
      )
      .handle("remove", ({ params }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const task = yield* store.task(params.id)
          if (!task) return yield* notFound()
          for (const id of [task.chatId, ...(task.taskChatId ? [task.taskChatId] : [])]) {
            const access = yield* store.chatAccess(id)
            if (!access || !v.chat(access)) return yield* notFound()
          }
          // Off the list first, so a turn that ends meanwhile reports to no one and wakes no agent.
          const work = yield* store.removeTask(task.id)
          for (const turn of work.turns) yield* runtime.interrupt(turn.chatId, turn.id)
          for (const chatId of work.chats) {
            // One by one: Stop on the whole chat leaves the person's own messages queued, and a task's first turn is one.
            for (const turn of yield* store.activeTurns(chatId)) if (turn.state === "queued") yield* runtime.interrupt(chatId, turn.id)
            yield* runtime.interrupt(chatId)
            yield* runtime.dropWaits(chatId)
          }
        }).pipe(Effect.uninterruptible)
      )
      // By hand (spec 030): from a chat the person sees, or a new private channel in a project they see. The agent must
      // be placed there (spec 041).
      .handle("create", ({ payload }) =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          const v = yield* seen
          const agent = yield* store.agent(payload.agentId)
          const projectId = payload.chatId ? undefined : payload.projectId!
          const access = payload.chatId ? yield* store.chatAccess(payload.chatId) : undefined
          const chat = payload.chatId && access && v.chat(access) ? yield* store.chat(payload.chatId) : undefined
          const place = chat ? chat.projectId : projectId !== undefined && v.project(projectId) && (yield* projectOk(store, projectId)) ? projectId : undefined
          // Spec 041: from a chat, one of its members or its project's crew; a new channel in a project, that crew.
          const crew = place ? yield* crewIds(store, place) : []
          const placed = !!agent && (chat ? chat.agentIds.includes(agent.id) || crew.includes(agent.id) : crew.includes(agent.id))
          if (!agent || place === undefined || !placed) return yield* notFound()
          const origin = chat ?? (yield* store.createChat({ projectId: place, agentIds: [agent.id], model: agent.model, ownerId: me, title: payload.title }))
          const text = payload.detail?.trim() || payload.title
          if (payload.start) return (yield* store.task(yield* runtime.startOwnTask({ origin, target: agent, title: payload.title, text, personId: me })))!
          const task = yield* store.createTask({ chatId: origin.id, taskChatId: null, agentId: agent.id, byAgentId: null, title: payload.title, detail: text !== payload.title ? text : null })
          yield* tasksChanged
          return (yield* store.task(task.id))!
        })
      )
      // A planned task starts: its chat, the message, the turn. Already started: answered as it is.
      .handle("start", ({ params }) =>
        Effect.gen(function* () {
          const v = yield* seen
          const task = yield* store.task(params.id)
          const access = task ? yield* store.chatAccess(task.chatId) : undefined
          if (!task || !access || !v.chat(access)) return yield* notFound()
          if (task.taskChatId || task.closed) return task
          const [origin, agent] = [yield* store.chat(task.chatId), yield* store.agent(task.agentId)]
          if (!origin || !agent) return yield* notFound()
          const text = (yield* store.taskDetail(task.id)) || task.title
          yield* runtime.startOwnTask({ origin, target: agent, title: task.title, text, personId: (yield* Actor).id, taskId: task.id })
          return (yield* store.task(task.id))!
        })
      )
  })
)
