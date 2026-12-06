import { Api } from "@zorel/contracts"
import { tasksChanged } from "../changes.ts"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Store } from "../db.ts"
import { Actor } from "../access.ts"
import { Runtime } from "../runtime.ts"
import { crewIds, notFound, projectOk, seen } from "../route-helpers.ts"

// Tasks (spec 027): the ones whose chat the person sees. Closing or reopening is the person's own choice; no turn stops.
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
