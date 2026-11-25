// Spec 030 (D11): suggestions from a person's own connector accounts. Their routine "Sugestões das suas contas" reads
// those accounts and leaves suggestions with zorel_suggest; they start one as a task in a new private channel, or hide
// it. Only their owner ever sees them.
import { Api, ChatNeedsAgentError } from "@zorel/contracts"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Actor } from "./access.ts"
import { type Repository, Store } from "./db.ts"
import { notFound, projectOk, validAgents } from "./route-helpers.ts"
import { Runtime } from "./runtime.ts"
import { createRoutineFor, nextRun } from "./schedule.ts"
import { profileOf } from "./time-profile.ts"
import { textResult } from "./tools.ts"
import { accountOwner } from "./visibility.ts"

const SUGGEST_ROUTINE = "Sugestões das suas contas"
const SUGGEST_PROMPT =
  "Look through the connector accounts you can reach (mail, calendar, issues) for things the user will likely want done today: an e-mail waiting for an answer, a meeting to prepare, an issue assigned to them. For each one, call zorel_suggest. Suggest at most 5, only things worth doing; nothing found is a fine outcome."
// Offered only in that routine's chat (suggestionsIn); the same item (connector + key) twice is kept once.
export const SUGGEST_TOOL = {
  name: "zorel_suggest",
  description:
    "Leave the user a suggestion on their Tarefas › Hoje list, which they can start as a task or hide. connector: the service it came from (e.g. Gmail). key: a stable id of the item there (message or issue id), so it isn't suggested twice. title: what to do, short. detail: one or two lines of why.",
  inputSchema: {
    properties: { connector: { type: "string" }, key: { type: "string" }, title: { type: "string" }, detail: { type: "string" } },
    required: ["connector", "key", "title"]
  },
  writes: false
} as const

// Preferences: the person's choice (onboarding, Ajustes › Sugestões; absent until they answer) and their routine's id.
const settingKey = (me: string) => `suggestions:${me}`
const routineKey = (me: string) => `suggestionsRoutine:${me}`
const settingOf = (store: Repository, me: string) => Effect.map(store.preference(settingKey(me)), (v) => ({ enabled: v === undefined ? null : v === "1" }))

// Their routine (weekdays at 8) follows that choice: made with Zorel as them once they turn it on (so its runs read
// their own accounts), paused when they turn it off. Nothing is made before they say yes.
const ensureRoutine = (store: Repository, me: string) =>
  Effect.gen(function* () {
    const { enabled } = yield* settingOf(store, me)
    const id = yield* store.preference(routineKey(me))
    const own = id ? yield* store.routine(id) : undefined
    if (own) {
      if (own.enabled !== (enabled === true)) {
        const next = enabled && own.cron ? nextRun(own.cron, new Date(), (yield* profileOf(store)).zone) : null
        yield* store.updateRoutine(own.id, { enabled: enabled === true, ...(next && "at" in next && { nextRunAt: next.at }) })
      }
      return
    }
    if (enabled !== true) return
    const zorel = (yield* store.agents()).find((a) => a.builtin === "zorel")
    if (!zorel) return
    yield* createRoutineFor(store, zorel, { name: SUGGEST_ROUTINE, prompt: SUGGEST_PROMPT, cron: "0 8 * * 1-5", webhook: false }, (yield* profileOf(store)).zone).pipe(
      Effect.tap((r) => store.setPreference(routineKey(me), r.id)),
      Effect.catch((e) => Effect.logWarning("suggestions routine not made", e))
    )
  })

// Whether a chat is the one its owner's suggestions routine runs in: whose suggestions zorel_suggest leaves there.
export const suggestionsIn = (store: Repository, chatId: string) =>
  Effect.gen(function* () {
    const ownerId = yield* accountOwner(store, chatId)
    const id = yield* store.preference(routineKey(ownerId))
    const routine = id ? yield* store.routine(id) : undefined
    return routine?.chatId === chatId ? { ownerId } : undefined
  })

// What the built-in Zorel gets beyond ZOREL_TOOLS in a chat (suggestionsIn's answer): in its owner's suggestions
// routine, the owner's connector accounts, read tools only, and zorel_suggest. Elsewhere, nothing.
export const zorelExtra = (s: { ownerId: string } | undefined) => s && { connectorsOf: s.ownerId, readOnly: true as const, tools: new Set<string>([SUGGEST_TOOL.name]) }

// zorel_suggest: one suggestion for the routine's owner.
export const suggestCall = (store: Repository, ownerId: string, args: Record<string, unknown>) =>
  Effect.gen(function* () {
    const str = (k: string, max: number) => (typeof args[k] === "string" ? (args[k] as string).trim().slice(0, max) : "")
    const [connector, sourceKey, title] = [str("connector", 80), str("key", 200), str("title", 200)]
    if (!connector || !sourceKey || !title) return textResult("Give connector, key and title.", true)
    const fresh = yield* store.addSuggestion({ ownerId, connector, sourceKey, title, detail: str("detail", 500) })
    return textResult(fresh ? "Suggested." : "Already suggested before.")
  })

// Suggestions are their owner's alone; anyone else gets "not found".
export const SuggestionsGroup = HttpApiBuilder.group(Api, "suggestions", (h) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    return h
      .handle("list", () => Effect.flatMap(Actor, (me) => store.suggestionsOf(me.id)))
      .handle("setting", () => Effect.flatMap(Actor, (me) => settingOf(store, me.id)))
      .handle("setSetting", ({ payload }) =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          yield* store.setPreference(settingKey(me), payload.enabled ? "1" : "0")
          yield* ensureRoutine(store, me)
          return yield* settingOf(store, me)
        })
      )
      .handle("hide", ({ params }) =>
        Effect.gen(function* () {
          const s = yield* store.suggestion(params.id)
          if (!s || s.ownerId !== (yield* Actor).id) return yield* notFound()
          yield* store.setSuggestion(s.id, { state: "hidden" })
        })
      )
      // Iniciar: a new private channel with the picked agent, a task for it, and the suggestion as the first message.
      .handle("start", ({ params, payload }) =>
        Effect.gen(function* () {
          const me = (yield* Actor).id
          const s = yield* store.suggestion(params.id)
          const projectId = payload.projectId ?? null
          if (!s || s.ownerId !== me || s.state !== "open" || !(yield* projectOk(store, projectId)) || !(yield* validAgents(store, [payload.agentId], projectId))) return yield* notFound()
          const agent = yield* store.agent(payload.agentId)
          if (!agent) return yield* notFound()
          const chat = yield* store.createChat({ projectId, agentIds: [agent.id], model: agent.model, ownerId: me, title: s.title })
          const task = yield* store.createTask({ chatId: chat.id, taskChatId: null, agentId: agent.id, byAgentId: null, title: s.title })
          yield* store.setSuggestion(s.id, { state: "started", taskId: task.id })
          yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: `${s.title}\n\n${s.detail}`.trim() }, { personId: me }).pipe(Effect.catch(() => new ChatNeedsAgentError()))
          return { chatId: chat.id, taskId: task.id }
        })
      )
  })
)
