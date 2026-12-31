// Spec 062: every turn and task keeps the person's message it came from, so a chat can show one card per request.
import { expect, test } from "bun:test"
import { CONTINUE_PREFIX } from "@zorel/contracts"
import { Effect } from "effect"
import { Store } from "#server/db"
import { runWith, scripted, until } from "#server/fixtures/scripted-team"
import { Runtime } from "#server/runtime"

const world = Effect.gen(function* () {
  const store = yield* Store
  const runtime = yield* Runtime
  const agent = (name: string) => store.createAgent({ name, instructions: "", model: "x/y" })
  const [lead, helper, other] = [yield* agent("Lead"), yield* agent("Helper"), yield* agent("Other")]
  const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id, other.id], model: "x/y" })
  const quiet = until(() => Effect.gen(function* () {
    if ((yield* store.openTasks()).length) return false
    for (const c of yield* store.chats()) if ((yield* store.activeTurns(c.id)).length) return false
    return true
  }))
  /** Each task's title with the text of the message it came from. */
  const asked = Effect.gen(function* () {
    const said = new Map((yield* store.messages(chat.id)).map((m) => [m.id, m.text]))
    return Object.fromEntries((yield* store.requestTasks(chat.id)).map((t) => [t.title, said.get(t.requestId!)]))
  })
  return { store, runtime, lead, helper, other, chat, quiet, asked }
})

test("two requests in one chat keep their parts apart: hand-offs, a task's own plan, and what the lead gives after a report", () => {
  // Each step waits for the one before it, so every agent reads the message it is meant to answer.
  const slidesGiven = Promise.withResolvers<void>()
  const videoGiven = Promise.withResolvers<void>()
  return runWith(
    scripted(async (t) => {
      const give = async (agent: string, task: string, reply = true) => (await t.call("zorel_start_task", { agent, task, reply })).slice(0, 7)
      if (t.last === "posts") return give("@helper", "Blog")
      if (t.last === "slides") {
        const said = await give("@other", "Deck")
        slidesGiven.resolve()
        return said
      }
      if (t.last.startsWith("Task from") && t.last.includes("Blog")) {
        await t.call("zorel_task", { action: "create", title: "Pictures" })
        await slidesGiven.promise
        return "Status: done. Blog ready"
      }
      if (t.last.includes("Status: done. Blog ready")) {
        const said = await give("@helper", "Video", false)
        videoGiven.resolve()
        return said
      }
      if (t.last.startsWith("Task from") && t.last.includes("Deck")) await videoGiven.promise
      return "Status: done. ok"
    }),
    Effect.gen(function* () {
      const { store, runtime, chat, quiet, asked } = yield* world
      yield* runtime.send({ chatId: chat.id, clientId: "a", text: "posts" })
      yield* until(() => Effect.map(store.messages(chat.id), (all) => all.length === 2)) // the lead's reply to the first one is in
      yield* runtime.send({ chatId: chat.id, clientId: "b", text: "slides" })
      yield* quiet
      expect(yield* asked).toEqual({ Blog: "posts", Pictures: "posts", Deck: "slides", Video: "posts" })
    })
  )
})

test("a mention and Continue belong to the request they came from; a routine's prompt to none", () =>
  runWith(
    scripted(async (t) => {
      if (t.last === "go") return (await t.call("zorel_start_task", { agent: "@helper", task: "Site" })).slice(0, 7)
      if (t.last === "call them") return "@helper check the links"
      if (t.last === "@lead go on") return (await t.call("zorel_start_task", { agent: "@other", task: "After the stop", reply: false })).slice(0, 7)
      if (t.last === "every morning") return (await t.call("zorel_start_task", { agent: "@other", task: "Routine's own", reply: false })).slice(0, 7)
      return "Status: done. ok"
    }),
    Effect.gen(function* () {
      const { store, runtime, chat, quiet, asked } = yield* world
      yield* runtime.send({ chatId: chat.id, clientId: "a", text: "go" })
      yield* quiet
      yield* runtime.send({ chatId: chat.id, clientId: `${CONTINUE_PREFIX}1`, text: "@lead go on" })
      yield* quiet
      yield* runtime.send({ chatId: chat.id, clientId: "c", text: "call them" })
      yield* quiet
      yield* runtime.send({ chatId: chat.id, clientId: "r", text: "every morning" }, { run: { automatic: true, quiet: false, personId: null } })
      yield* quiet
      expect(yield* asked).toEqual({ Site: "go", "After the stop": "go", "check the links": "call them" })
      const routine = (yield* store.tasks({ open: true, limit: 50 })).find((t) => t.title === "Routine's own")
      expect(routine?.requestId ?? null).toBeNull()
    })
  ))

test("a routine's turn and what comes of it speak for who it was started for, not for whoever wrote last", () =>
  runWith(
    scripted(async (t) => (t.last === "call them" ? "@helper check the links" : "Status: done. ok")),
    Effect.gen(function* () {
      const { store, runtime, chat, quiet } = yield* world
      const persons = (clientId: string) =>
        Effect.gen(function* () {
          const first = (yield* store.turnByClientId(clientId))!
          return (yield* store.turnsIn("completed")).filter((x) => x.createdAt >= first.createdAt).map((x) => x.personId)
        })
      yield* runtime.send({ chatId: chat.id, clientId: "a", text: "hello" }, { personId: "bia" })
      yield* quiet
      yield* runtime.send({ chatId: chat.id, clientId: "r", text: "call them" }, { run: { automatic: true, quiet: false, personId: "ana" } })
      yield* quiet
      const after = yield* persons("r")
      expect(after.length).toBeGreaterThan(1)
      expect(new Set(after)).toEqual(new Set(["ana"]))
      yield* runtime.send({ chatId: chat.id, clientId: "own", text: "hello" }, { run: { automatic: true, quiet: false, personId: null } })
      yield* quiet
      expect(yield* persons("own")).toEqual([null]) // the chat's owner
    })
  ))
