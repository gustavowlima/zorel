// Spec 058: a lead takes a goal, hands its parts out, hears back once, goes on until the goal is met, and stops by itself
// when only the person can move it. The model is scripted; everything else is the real runtime.
import { expect, test } from "bun:test"
import { Effect, Stream } from "effect"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MAX_CHAIN_TURNS, MAX_STALL } from "./chain-plan"
import { LEAD_RULE, TEAM_WORK_RULE } from "#server/memory/context"
import { Store } from "#server/db"
import { runWith, scripted, texts, type Turn, until } from "#server/fixtures/scripted-team"
import { MAX_OPEN_TASKS_KEY, Runtime } from "#server/runtime"
import { HELD } from "./approvals"
import { addChecks, BOARD_MAX, boardText, CHECKS_MAX, doneWhen, unproven } from "./tasks"

const team = (names: ReadonlyArray<string>, path?: string) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const agents = []
    for (const name of names) agents.push(yield* store.createAgent({ name, instructions: "", model: "x/y" }))
    const chat = yield* store.createChat({ projectId: path ? (yield* store.createProject({ name: "Shop", brief: "", path })).id : null, agentIds: agents.map((a) => a.id), model: "x/y" })
    const say = (text: string) => runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text })
    // At rest: no turn at work or queued here or in a task, and still so a moment later.
    const rest = Effect.gen(function* () {
      const quiet = Effect.gen(function* () {
        for (const c of yield* store.chats()) if (runtime.busy(c.id) || (yield* store.activeTurns(c.id)).length) return false
        return true
      })
      yield* until(() => Effect.gen(function* () {
        if (!(yield* quiet)) return false
        yield* Effect.sleep("60 millis")
        return yield* quiet
      }))
    })
    const stops = Effect.gen(function* () {
      const seen: string[] = []
      yield* runtime.subscribeChat(chat.id).pipe(Stream.runForEach((e) => Effect.sync(() => { if (e._tag === "handoff" && e.stop) seen.push(e.stop) })), Effect.forkScoped)
      yield* Effect.sleep("20 millis")
      return seen
    })
    return { store, runtime, agents, chat, say, rest, stops }
  })
const idOf = (json: string) => (JSON.parse(json) as { id: string }).id

const asked = (t: Turn) => t.last.split("\n\n")[1] // the task itself, without what surrounds it

// One goal, two parts at once, a third that needs both, whatever the work is.
const KINDS = [
  { kind: "code", lead: "Tech Lead", first: ["Backend", "Write the API"], second: ["Frontend", "Build the screen"], last: ["Tester", "Test both together"] },
  { kind: "content", lead: "Editor", first: ["Researcher", "Collect the facts"], second: ["Designer", "Draw the cover"], last: ["Writer", "Write the article"] },
  { kind: "research", lead: "Coordinator", first: ["Prices", "Compare the prices"], second: ["Rules", "Check the rules"], last: ["Analyst", "Recommend one"] }
] as const
for (const { kind, lead, first, second, last } of KINDS)
  test(`a ${kind} team takes a goal to its end with no one driving`, () => {
    const leadSaw: string[] = []
    let goal = ""
    const refused: string[] = []
    const engine = scripted(async (t) => {
      const start = ([agent, task]: readonly [string, string]) => t.call("zorel_start_task", { agent: `@${agent.toLowerCase()}`, task })
      if (t.last.includes("You are reviewing")) return "Verdict: approved"
      if (t.last.startsWith("Task from")) {
        await Bun.sleep(asked(t) === first[1] ? 10 : 40)
        return `Status: done. Result: ${asked(t)} delivered`
      }
      leadSaw.push(t.last)
      if (leadSaw.length === 1) {
        goal = idOf(await t.call("zorel_task", { action: "create", title: "The launch", done_when: ["It is live"] }))
        await start(first)
        await start(second)
        await Bun.sleep(80) // still writing while both come back: neither is lost
        return "Both started"
      }
      if (leadSaw.length === 2) return (await start(last), "Third started")
      if (leadSaw.length === 3) {
        refused.push(await t.call("zorel_task", { action: "close", task: goal }))
        await t.call("zorel_task", { action: "check", task: goal, item: 1, proof: "opened the page" })
        refused.push(await t.call("zorel_task", { action: "close", task: goal }))
        await t.call("zorel_request_review", { agent: `@${last[0].toLowerCase()}`, subject: "All of it" })
        return "Being reviewed"
      }
      await t.call("zorel_task", { action: "close", task: goal })
      return "The launch is ready"
    })
    return runWith(engine, Effect.gen(function* () {
      const { store, chat, say, rest, agents } = yield* team([lead, first[0], second[0], last[0]])
      yield* say("We need the launch") // no @: the lead's
      yield* until(() => Effect.map(texts(store, chat.id), (m) => m.at(-1) === "The launch is ready"))
      yield* rest
      expect(leadSaw).toHaveLength(4) // the goal, both results at once, the third, the review
      expect(refused).toEqual([expect.stringContaining("without proof: 1. It is live"), expect.stringContaining("no teammate reviewed the result")])
      expect(yield* store.tasks({ open: true, chatId: chat.id, limit: 50 })).toEqual([]) // the parts closed with the goal
      const seen = yield* store.messages(chat.id)
      expect(seen.filter((m) => m.role === "user")).toHaveLength(1) // the person wrote once
      expect(seen.filter((m) => m.text.includes("delivered")).map((m) => m.agentId)).toEqual([agents[1]!.id, agents[2]!.id, agents[3]!.id])
      expect(seen.findIndex((m) => m.text === "Both started")).toBeLessThan(seen.findIndex((m) => m.text.includes("delivered"))) // both moved past the reply that hid them
      expect(yield* store.plannedTasks(chat.id)).toEqual([])
      expect((yield* store.openApprovals())).toEqual([])
    }))
  })

test("a chat with one model for everyone gives it to its tasks; without it each agent keeps its own", () =>
  runWith(scripted(async (t) => (t.last === "go" ? (await t.call("zorel_start_task", { agent: "@ana", task: "Part" }), "started") : "Status: done.")), Effect.gen(function* () {
    const { store, chat, say, rest, agents } = yield* team(["Lead", "Ana"])
    const taskModels = Effect.map(store.chats(), (all) => all.filter((c) => c.parentId === chat.id).map((c) => [c.model, c.modelPinned]))
    yield* say("go")
    yield* rest
    expect(yield* taskModels).toEqual([["x/y", false]])
    yield* store.updateChat(chat.id, { model: "x/shared", modelPinned: true, agentIds: agents.map((a) => a.id) })
    yield* say("go")
    yield* rest
    expect(yield* taskModels).toContainEqual(["x/shared", true])
  })))

test("a teammate opens the project's own site without a card; one that publishes first still asks", () => {
  const path = mkdtempSync(join(tmpdir(), "zorel-site-"))
  const serve = "bun -e 'Bun.serve({ port: Number(process.env.PORT), fetch: () => new Response(String(1)) })'"
  writeFileSync(join(path, "package.json"), JSON.stringify({ scripts: { dev: serve, ship: `git push; ${serve}` } }))
  writeFileSync(join(path, "bun.lock"), "")
  const heard: string[] = []
  const engine = scripted(async (t) => {
    heard.push(await t.call("zorel_preview", { script: t.last }))
    return "ok"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, agents, chat, say, rest } = yield* team(["Dev"], path)
    yield* store.updateAgent(agents[0]!.id, { access: "workspace" })
    yield* say("dev")
    yield* until(() => Effect.sync(() => heard.length === 1), 5000) // a real server and browser: 12 s in CI (2026-12-26)
    expect(heard[0]).toContain("Running at http://localhost:")
    yield* rest
    yield* say("ship")
    yield* until(() => Effect.map(store.openApprovals(), (a) => a.length === 1))
    expect((yield* store.openApprovals())[0]!.tool).toBe("zorel_preview")
    yield* runtime.interrupt(chat.id)
  }))
}, 60_000)

test("a blocked part wakes the lead at once; the others come back later, together", () => {
  const woke: string[] = []
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Task from")) {
      if (asked(t) === "Fast") return "Status: blocked. No access."
      await Bun.sleep(150)
      return "Status: done. Slow one ready"
    }
    if (t.last === "go") {
      await t.call("zorel_start_task", { agent: "@ana", task: "Fast" })
      await t.call("zorel_start_task", { agent: "@bob", task: "Slow" })
      return "started"
    }
    woke.push(t.last.includes("blocked") ? "blocked" : t.last.includes("Slow one") ? "slow" : t.last)
    return "ok"
  })
  return runWith(engine, Effect.gen(function* () {
    const { say, rest } = yield* team(["Lead", "Ana", "Bob"])
    yield* say("go")
    yield* rest
    expect(woke).toEqual(["blocked", "slow"])
  }))
})

test("an open goal with nobody working calls its agent again, and stops after a few times with nothing moving", () => {
  let calls = 0
  const boards: boolean[] = []
  const engine = scripted(async (t) => {
    if (calls++ === 0) await t.call("zorel_task", { action: "create", title: "The launch", done_when: ["It is live"] })
    else boards.push(t.last.startsWith("[Zorel, automatic]") && t.system.includes("The launch (open"))
    return `thinking ${calls}`
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, chat, say, rest, stops } = yield* team(["Lead", "Ana"])
    const seen = yield* stops
    yield* say("We need the launch")
    yield* until(() => Effect.sync(() => seen.includes("stall")))
    yield* rest
    expect(boards).toEqual(Array(MAX_STALL).fill(true)) // each saw the board, and none left a message as if the person wrote it
    expect((yield* store.messages(chat.id)).filter((m) => m.role === "user")).toHaveLength(1)
    expect(seen).toEqual(["stall"])
  }))
})

test("a goal that waits for the person calls nobody; without a goal nobody is called either", () => {
  let calls = 0
  const engine = scripted(async (t) => {
    calls++
    if (t.last !== "We need the launch") return "hi"
    const id = idOf(await t.call("zorel_task", { action: "create", title: "The launch", done_when: ["It is live"] }))
    expect(await t.call("zorel_task", { action: "update", task: id, status: "waiting" })).toContain("waiting")
    expect(await t.call("zorel_task", { action: "list" })).toContain("Lead: The launch (waiting for the user")
    return "I need the budget"
  })
  return runWith(engine, Effect.gen(function* () {
    const { say, rest } = yield* team(["Lead", "Ana"])
    yield* say("hello")
    yield* rest
    yield* say("We need the launch")
    yield* rest
    expect(calls).toBe(2)
  }))
})

test("the person's Stop, and tasks the person wrote, call nobody", () => {
  let calls = 0
  const engine = scripted(async (t) => {
    calls++
    if (t.last !== "We need the launch") return "hi"
    await t.call("zorel_task", { action: "create", title: "The launch", done_when: ["It is live"] })
    return new Promise<string>(() => {})
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, chat, agents, say, rest } = yield* team(["Lead", "Ana"])
    yield* store.createTask({ chatId: chat.id, taskChatId: null, agentId: agents[1]!.id, byAgentId: null, title: "Mine to start" })
    yield* say("hello")
    yield* rest
    yield* say("We need the launch")
    yield* until(() => Effect.map(store.plannedTasks(chat.id), (t) => t.length === 1))
    yield* runtime.interrupt(chat.id)
    yield* rest
    expect(calls).toBe(2)
  }))
})

test("results that keep starting work stop at the chain's budget, and the chat says so", () => {
  let n = 0
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Task from")) return "Status: done."
    await t.call("zorel_start_task", { agent: "@ana", task: `Again ${++n}` })
    return `round ${n}`
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, chat, say, rest, stops } = yield* team(["Lead", "Ana"])
    const seen = yield* stops
    yield* say("go")
    yield* until(() => Effect.sync(() => seen.includes("budget")))
    yield* rest
    expect(n).toBe(MAX_CHAIN_TURNS + 1)
    expect((yield* store.chainOf(chat.id)).spent).toBe(MAX_CHAIN_TURNS)
  }))
}, 20_000)

test("only a team's agents are told to work as one, and only the first leads", () => {
  const systems = new Map<string, string>()
  const engine = scripted((t) => (systems.set(t.last, t.system), "ok"))
  return runWith(engine, Effect.gen(function* () {
    const t = yield* team(["Lead", "Ana"])
    yield* t.say("to the lead")
    yield* t.rest
    yield* t.say("@ana to ana")
    yield* t.rest
    const solo = yield* team(["Solo"])
    yield* solo.say("alone")
    yield* solo.rest
    expect(systems.get("to the lead")).toContain(LEAD_RULE)
    expect(systems.get("@ana to ana")).toContain(TEAM_WORK_RULE)
    expect(systems.get("@ana to ana")).toContain("Lead leads this team.")
    expect(systems.get("@ana to ana")).not.toContain("You lead this team")
    expect(systems.get("alone")).not.toContain(TEAM_WORK_RULE)
  }))
})

test("the board: what is left, how it stands, and no more than it can hold", () => {
  const one = (over: object) => ({ id: "t", agentId: "a", byAgentId: "a", taskChatId: null, title: "Goal", outcome: null, closed: null, updatedAt: 0, ...over })
  const text = boardText([one({}), one({ outcome: "blocked" }), one({ agentId: "b", taskChatId: "c" }), one({ agentId: "b", taskChatId: "c", outcome: "partial" }), one({ taskChatId: "c", outcome: "done" })], (id) => id.toUpperCase(), 5 * 60_000)
  expect(text.split("\n")).toEqual([
    "- [t] A: Goal (open, 5 min since it changed)",
    "- [t] A: Goal (waiting for the user, 5 min since it changed)",
    "- [t] B: Goal (in progress, 5 min since it changed)",
    "- [t] B: Goal (partial, 5 min since it changed)"
  ])
  expect(boardText(Array.from({ length: BOARD_MAX + 3 }, () => one({})), (id) => id, 0).split("\n").at(-1)).toBe("- and 3 more")
  expect(boardText([], (id) => id, 0)).toBe("")
})

test("what counts as done: a short list, nothing twice, and what is left without proof", () => {
  expect(doneWhen(undefined)).toEqual([])
  expect(doneWhen(["  Tests   pass ", "Page opens"])).toEqual(["Tests pass", "Page opens"])
  for (const bad of ["Tests pass", [], [""], [1], ["x".repeat(201)], Array(CHECKS_MAX + 1).fill("x")]) expect(typeof doneWhen(bad)).toBe("string")
  const checks = addChecks([{ text: "Tests pass", proof: "14 pass" }], ["tests pass", "Page opens", "page opens"])
  expect(checks).toEqual([{ text: "Tests pass", proof: "14 pass" }, { text: "Page opens", proof: null }])
  expect(unproven(checks)).toBe("2. Page opens")
  const goal = { id: "t", agentId: "a", byAgentId: "a", taskChatId: null, title: "Goal", outcome: null, closed: null, updatedAt: 0, checks }
  expect(boardText([goal], (id) => id, 0).split("\n").slice(1)).toEqual(["  1. [x] Tests pass (14 pass)", "  2. [ ] Page opens"])
})

test("a teammate that says done without every proof delivered a part of it, and the lead hears what is missing", () => {
  const heard: string[] = []
  const answers: string[] = []
  let goal = ""
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Task from")) {
      const id = /task "([^"]+)"/.exec(t.last)![1]!
      expect(t.last).toContain("1. [ ] Tests pass\n2. [ ] Page opens")
      answers.push(await t.call("zorel_task", { action: "check", task: id, item: 1, proof: "14 pass" }))
      answers.push(await t.call("zorel_task", { action: "check", task: id, item: 3, proof: "x" }), await t.call("zorel_task", { action: "check", task: id, item: 2 }), await t.call("zorel_task", { action: "check", task: goal, item: 1, proof: "not mine" }))
      return "Status: done. Result: built"
    }
    heard.push(t.last)
    if (heard.length === 1) {
      answers.push(await t.call("zorel_task", { action: "create", title: "The launch" }))
      goal = idOf(await t.call("zorel_task", { action: "create", title: "The launch", done_when: ["It is live"] }))
      await t.call("zorel_start_task", { agent: "@ana", task: "Build it", done_when: ["Tests pass", "Page opens"] })
      return "started"
    }
    await t.call("zorel_task", { action: "check", task: goal, item: 1, proof: "opened it" })
    answers.push(await t.call("zorel_task", { action: "close", task: goal }))
    return "ready"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, chat, say, rest } = yield* team(["Lead", "Ana"])
    yield* say("We need the launch")
    yield* until(() => Effect.map(texts(store, chat.id), (m) => m.at(-1) === "ready"))
    yield* rest
    expect(heard[1]).toContain("Without proof yet (read by the server): 2. Page opens.")
    expect(answers).toEqual([
      expect.stringContaining("refused: Say what counts as done"),
      "Marked. Without proof yet: 2. Page opens",
      expect.stringContaining("refused: item"),
      expect.stringContaining("refused: proof"),
      expect.stringContaining("refused: No task"), // the lead's goal isn't the teammate's to mark
      expect.stringContaining('"closed":"done"') // one part, and nobody but its maker to review it
    ])
    const closed = yield* store.tasks({ open: false, chatId: chat.id, limit: 50 })
    expect(closed.map((x) => [x.title, x.outcome, x.closed]).sort()).toEqual([["Build it", "partial", "done"], ["The launch", null, "done"]])
  }))
})

test("a task that ends on a word along the way is asked once for its result; the one who asked hears only that", () => {
  const asks: string[] = []
  const heard: string[] = []
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Task from")) return "I read four shops and I'm finishing the summary."
    if (t.last.startsWith("[Zorel, automatic] The task isn't handed in")) {
      asks.push(t.last)
      return heard.length ? "Still on it." : "Status: done. Result: the summary"
    }
    if (t.last === "go" || t.last === "again") return (await t.call("zorel_start_task", { agent: "@ana", task: `Read shops, ${t.last}` }), "started")
    heard.push(t.last)
    return "ok"
  })
  return runWith(engine, Effect.gen(function* () {
    const { say, rest } = yield* team(["Lead", "Ana"])
    yield* say("go")
    yield* rest
    expect(heard).toEqual([expect.stringContaining("Result: the summary")])
    yield* say("again")
    yield* rest
    expect(heard).toHaveLength(2)
    expect(heard[1]).toContain("Still on it.") // asked once: what it says next goes on as it is
    expect(asks).toHaveLength(2)
  }))
})

test("a goal waits for the parts still at work, and for a new review when files changed after the approval", () => {
  const path = mkdtempSync(join(tmpdir(), "zorel-review-"))
  const lead: string[] = []
  const closes: string[] = []
  let goal = ""
  const engine = scripted(async (t) => {
    if (t.last.includes("You are reviewing")) return "Verdict: approved"
    if (t.last.startsWith("Task from")) return (await Bun.sleep(80), "Status: done.")
    lead.push(t.last)
    const close = async () => void closes.push(await t.call("zorel_task", { action: "close", task: goal }))
    const review = () => t.call("zorel_request_review", { agent: "@bob", subject: "The page" })
    if (lead.length === 1) {
      goal = idOf(await t.call("zorel_task", { action: "create", title: "The launch", done_when: ["It is live"] }))
      await t.call("zorel_task", { action: "check", task: goal, item: 1, proof: "opened it" })
      await t.call("zorel_start_task", { agent: "@ana", task: "Build it" })
      await close()
      return "started"
    }
    if (lead.length === 2) return (writeFileSync(join(path, "page.css"), "a"), await review())
    if (lead.length === 3) return (writeFileSync(join(path, "page.css"), "b"), await close(), await review()) // the same words: still a new review
    await close()
    return "ready"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, chat, say, rest } = yield* team(["Lead", "Ana", "Bob"], path)
    yield* say("We need the launch")
    yield* until(() => Effect.map(texts(store, chat.id), (m) => m.at(-1) === "ready"))
    yield* rest
    expect(closes).toEqual([
      expect.stringContaining('Ana is still working on "Build it"'),
      expect.stringContaining("refused: These files changed after the approval: page.css."),
      expect.stringContaining('"closed":"done"')
    ])
    expect(yield* store.tasks({ open: true, chatId: chat.id, limit: 50 })).toEqual([])
  }))
})

for (const [how, closes] of [["a mention", true], ["a new task", false]] as const)
  test(`the same teammate asked twice by ${how}: the goal ${closes ? "closes, it is one part sent back" : "has two parts, and waits for a review"}`, () => {
    let goal = ""
    let turns = 0
    let close = ""
    const engine = scripted(async (t) => {
      if (!t.system.includes(LEAD_RULE)) return "Status: done. Result: the titles."
      turns++
      if (turns === 1) {
        goal = idOf(await t.call("zorel_task", { action: "create", title: "Five titles", done_when: ["Five of them"] }))
        await t.call("zorel_task", { action: "check", task: goal, item: 1, proof: "counted them" })
      }
      if (turns > 2) {
        close ||= await t.call("zorel_task", { action: "close", task: goal })
        return "ready"
      }
      const task = turns === 1 ? "Write five titles" : "Two are missing: write them"
      if (closes) return `@ana ${task}`
      await t.call("zorel_start_task", { agent: "@ana", task })
      return "asked"
    })
    return runWith(engine, Effect.gen(function* () {
      const { say } = yield* team(["Lead", "Ana", "Bob"])
      yield* say("We need five titles")
      yield* until(() => Effect.succeed(close !== ""))
      expect(close).toContain(closes ? '"closed":"done"' : "several parts")
    }))
  })

test("a card nobody answers doesn't hold the team: the lead goes on without that part, and hears when it comes back", () => {
  const keep = HELD.ms
  HELD.ms = 60
  const lead: string[] = []
  const boards: boolean[] = []
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Task from")) {
      if (asked(t) === "Free") return (await Bun.sleep(200), "Status: done. Free one ready") // after the lead was told
      if (asked(t) === "Extra") return "Status: done. Extra ready"
      await t.call("zorel_create_agent", { name: "Nia", instructions: "Help" })
      return "Status: done. Held one ready"
    }
    const what = t.last.startsWith("[Zorel, automatic] A part") ? "held" : ["Free one", "Extra", "Held one"].find((x) => t.last.includes(x)) ?? "go"
    lead.push(what)
    boards.push(t.system.includes("Held (waiting for the user's OK"))
    if (what === "go") {
      await t.call("zorel_start_task", { agent: "@ana", task: "Held" })
      await t.call("zorel_start_task", { agent: "@bob", task: "Free" })
    }
    if (what === "held") await t.call("zorel_start_task", { agent: "@bob", task: "Extra" })
    return `heard ${what}`
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, chat, say, rest } = yield* team(["Lead", "Ana", "Bob"])
    yield* say("go")
    yield* until(() => Effect.sync(() => lead.includes("Free one") && lead.includes("Extra")))
    const cards = yield* store.openApprovals()
    expect(cards).toHaveLength(1) // still the person's: nothing answered it
    expect(lead.slice(0, 2)).toEqual(["go", "held"])
    expect(boards.slice(0, 2)).toEqual([false, true])
    yield* runtime.decide(cards[0]!.id, "denied").pipe(Effect.orDie)
    yield* until(() => Effect.sync(() => lead.includes("Held one")))
    yield* rest
    expect(lead.filter((x) => x === "held")).toHaveLength(1)
    expect(lead).toHaveLength(5)
    expect((yield* store.messages(chat.id)).filter((m) => m.role === "user")).toHaveLength(1) // no message as if the person wrote it
  })).finally(() => {
    HELD.ms = keep
  })
})

test("a card answered in time calls nobody", () => {
  let calls = 0
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Task from")) return (await t.call("zorel_create_agent", { name: "Nia", instructions: "Help" }), "Status: done.")
    if (calls++ === 0) await t.call("zorel_start_task", { agent: "@ana", task: "Part" })
    return "ok"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, say, rest } = yield* team(["Lead", "Ana"])
    yield* say("go")
    yield* until(() => Effect.map(store.openApprovals(), (a) => a.length === 1))
    yield* runtime.decide((yield* store.openApprovals())[0]!.id, "denied").pipe(Effect.orDie)
    yield* rest
    expect(calls).toBe(2) // the goal, the result
  }))
})

test("a chat hands out as many tasks at once as Settings says", () => {
  const said: string[] = []
  let asked = () => {}
  const allAsked = new Promise<void>((go) => (asked = go))
  const engine = scripted(async (t) => {
    if (t.last !== "go") return allAsked.then(() => "Status: done") // none ends while the lead still asks
    for (const task of ["One", "Two", "Three"]) said.push(await t.call("zorel_start_task", { agent: "@ana", task }))
    asked()
    return "started"
  })
  return runWith(engine, Effect.gen(function* () {
    const store = yield* Store
    yield* store.setPreference(MAX_OPEN_TASKS_KEY, "2")
    const ids: string[] = []
    for (const name of ["Lead", "Ana"]) ids.push((yield* store.createAgent({ name, instructions: "", model: "x/y" })).id)
    const chat = yield* store.createChat({ projectId: null, agentIds: ids, model: "x/y" })
    yield* (yield* Runtime).send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "go" })
    yield* until(() => Effect.sync(() => said.length === 3))
    expect(said.map((x) => x.startsWith("refused: This chat already waits on 2 tasks"))).toEqual([false, false, true])
  }))
})
