// Spec 063: an agent leaves a command running, ends its reply, and is called back once when it ends, whatever way it ends.
import { afterEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { Store } from "./db"
import { commandBox } from "./engines/command-box"
import { reachOf } from "./engines/fs-scope"
import { runWith, scripted, texts, type Turn, until } from "./fixtures/scripted-team"
import { Runtime } from "./runtime"
import { WAITS } from "./runtime/waits"

const CALLED = "[Zorel, automatic] The command you left running"
const minuteMs = WAITS.minuteMs
const { fileMax, shownMax } = WAITS
afterEach(() => Object.assign(WAITS, { minuteMs, fileMax, shownMax }))

/** An agent that leaves `command` running when told "go", and answers its call back with what it was told. */
const leaves = (command: string, more: Record<string, unknown> = {}, seen: string[] = []) =>
  scripted(async (t: Turn) => {
    if (t.last.startsWith(CALLED)) {
      seen.push(t.last)
      return `Back: ${t.last.split("\n")[0]!.slice(CALLED.length + 1)}`
    }
    if (t.last !== "go") return `Heard: ${t.last}`
    const said = await t.call("zorel_wait", { command, why: "the test suite", ...more })
    return said.startsWith("Running") ? "Left it running." : said
  })
const world = (access: "full" | "workspace" | "ask" = "full") =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const agent = yield* store.createAgent({ name: "Coder", instructions: "", model: "x/y", access })
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
    const say = (text: string) => runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text })
    const said = (start: string) => until(() => Effect.map(texts(store, chat.id), (all) => all.some((x) => x.startsWith(start))), 1500)
    const only = Effect.map(store.waitsOf(chat.id), (all) => all[0]!)
    return { store, runtime, agent, chat, say, said, only }
  })

test("ends with an error: the agent is called back once, with the exit code and what was printed", () => {
  const seen: string[] = []
  return runWith(leaves("echo two failed; exit 3", {}, seen), Effect.gen(function* () {
    const { store, chat, say, said, only } = yield* world()
    yield* say("go")
    yield* said("Back: ended with an error (exit code 3)")
    yield* Effect.sleep("100 millis")
    expect(yield* texts(store, chat.id)).toHaveLength(3) // your message, its reply, the one it came back with: nothing written in your name
    expect(seen).toHaveLength(1)
    expect(seen[0]).toContain("two failed")
    expect(yield* only).toMatchObject({ state: "ended", exitCode: 3, called: true, why: "the test suite" })
  }))
})

test("a message while it runs is answered and stops nothing; Stop ends all it started, and the agent is told who did", () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-wait-"))
  const [beat, child, parent] = [join(dir, "beat"), join(dir, "child.js"), join(dir, "parent.js")]
  writeFileSync(child, `setInterval(() => require("fs").writeFileSync(${JSON.stringify(beat)}, String(Date.now())), 50)`)
  // Out of its parent's process group: a signal to the group alone would leave it running.
  writeFileSync(parent, `require("child_process").spawn(process.execPath, [${JSON.stringify(child)}], { detached: process.platform !== "win32", stdio: "ignore" }); setInterval(() => {}, 1000)`)
  const command = `${process.platform === "win32" ? "& " : ""}'${process.execPath}' '${parent}'`
  const beats = () => { try { return readFileSync(beat, "utf8") } catch { return "" } }
  return runWith(leaves(command), Effect.gen(function* () {
    const { runtime, say, said, only } = yield* world()
    yield* say("go")
    yield* until(() => Effect.sync(() => beats() !== ""), 1500)
    yield* say("how is it going?")
    yield* said("Heard: how is it going?")
    expect((yield* only).state).toBe("running")
    yield* runtime.stopWait((yield* only).id)
    const last = beats()
    yield* Effect.sleep("400 millis")
    expect(beats()).toBe(last)
    yield* said("Back: was stopped by the user")
    expect((yield* only).state).toBe("stopped")
  })).finally(() => rmSync(dir, { recursive: true, force: true }))
}, 30_000)

test("past its limit it is stopped, and its agent told; a fourth at once is refused", () => {
  WAITS.minuteMs = 1_500
  return runWith(
    scripted(async (t) => {
      if (t.last.startsWith(CALLED)) return `Back: ${t.last.split("\n")[0]!.slice(CALLED.length + 1)}`
      const said = []
      for (const n of [1, 2, 3, 4]) said.push((await t.call("zorel_wait", { command: "sleep 60", why: `try ${n}`, minutes: 1 })).slice(0, 30))
      return said.join("|")
    }),
    Effect.gen(function* () {
      const { store, chat, say, said } = yield* world()
      yield* say("go")
      yield* said("Running")
      expect((yield* texts(store, chat.id))[1]!.split("|")[3]).toStartWith("refused: 3 commands are")
      yield* until(() => Effect.map(store.waitsOf(chat.id), (all) => all.length === 3 && all.every((w) => w.state === "limit" && w.called)), 1500)
      yield* said("Back: passed its limit")
    })
  )
}, 30_000)

test("Zorel closes under it: the next start calls the agent, tells it was cut, and runs nothing again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-wait-"))
  const db = join(dir, "zorel.db")
  const ran = join(dir, "ran")
  writeFileSync(ran, "")
  const seen: string[] = []
  const engine = leaves(`echo once >> '${ran}'; sleep 60`, {}, seen)
  let chatId = ""
  await runWith(engine, Effect.gen(function* () {
    const { chat, say, said } = yield* world()
    chatId = chat.id
    yield* say("go")
    yield* said("Left it running.")
    yield* until(() => Effect.sync(() => readFileSync(ran, "utf8") !== ""), 1500)
  }), db)
  expect(seen).toHaveLength(0)
  const again = Effect.gen(function* () {
    const store = yield* Store
    yield* until(() => Effect.map(texts(store, chatId), (all) => all.some((x) => x.startsWith("Back: was cut midway"))), 1500)
    yield* Effect.sleep("100 millis")
    return (yield* store.waitsOf(chatId)).map((w) => [w.state, w.called])
  })
  expect(await runWith(engine, again, db)).toEqual([["cut", true]])
  expect(await runWith(engine, again, db)).toEqual([["cut", true]]) // a second start calls nobody
  expect(seen).toHaveLength(1)
  expect(readFileSync(ran, "utf8").trim().split(/\s+/)).toEqual(["once"])
  rmSync(dir, { recursive: true, force: true })
}, 30_000)

test("a task isn't handed in while its agent's command runs: whoever asked hears the result, not that it is waiting", () =>
  runWith(
    scripted(async (t) => {
      if (t.last === "go") return (await t.call("zorel_start_task", { agent: "@tester", task: "Run the suite" })).slice(0, 4)
      if (t.last.includes("Task from")) {
        await t.call("zorel_wait", { command: "sleep 1; echo green", why: "the suite" })
        return "The suite is running."
      }
      if (t.last.startsWith(CALLED)) return `Status: done. Result: ${t.last.includes("green") ? "green" : "?"}`
      return "Thanks."
    }),
    Effect.gen(function* () {
      const { store, runtime, agent } = yield* world()
      const tester = yield* store.createAgent({ name: "Tester", instructions: "", model: "x/y", access: "full" })
      const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id, tester.id], model: "x/y" })
      yield* runtime.send({ chatId: chat.id, clientId: "a", text: "go" })
      yield* until(() => Effect.map(texts(store, chat.id), (all) => all.includes("Thanks.")), 1500)
      const all = yield* texts(store, chat.id)
      expect(all.filter((x) => x.includes("Open the task"))).toHaveLength(1)
      expect(all.some((x) => x.includes("Result: green"))).toBe(true)
      expect(all.some((x) => x.includes("The suite is running"))).toBe(false)
    })
  ), 30_000)

test("below full access it asks as a command does: a no runs nothing, a yes runs what the card showed", () =>
  runWith(leaves("echo yes"), Effect.gen(function* () {
    const { store, runtime, chat, say, said, only } = yield* world("ask")
    const card = Effect.gen(function* () {
      yield* until(() => Effect.map(store.openApprovals(chat.id), (all) => all.length === 1))
      return (yield* store.openApprovals(chat.id))[0]!
    })
    yield* say("go")
    const first = yield* card
    expect(first).toMatchObject({ kind: "command", args: "echo yes", title: { key: "approval.titles.wait" }, consequence: { params: { minutes: "60" } } })
    expect(yield* store.waitsOf(chat.id)).toHaveLength(0)
    yield* runtime.decide(first.id, "denied")
    yield* said("refused:")
    expect(yield* store.waitsOf(chat.id)).toHaveLength(0)
    yield* say("go")
    yield* runtime.decide((yield* card).id, "approved")
    yield* said("Back: ended well")
    expect((yield* only).command).toBe("echo yes")
  })), 30_000)

test("the internet is always asked for below full access, and the card says so", () =>
  runWith(leaves("echo hi", { internet: true }), Effect.gen(function* () {
    const { store, runtime, chat, say, said } = yield* world("workspace")
    yield* say("go")
    yield* until(() => Effect.map(store.openApprovals(chat.id), (all) => all.length === 1))
    const [card] = yield* store.openApprovals(chat.id)
    expect(card!.title?.key).toBe("approval.titles.waitOnline")
    yield* runtime.decide(card!.id, "denied")
    yield* said("refused:")
  })))

test("a long output keeps its start and its end, and the call back carries only the last part", () => {
  WAITS.fileMax = 2_000
  const seen: string[] = []
  const line = "x".repeat(50)
  const command = `${process.platform === "win32" ? "& " : ""}'${process.execPath}' -e 'console.log("first"); for (let i = 0; i < 4000; i++) console.log("${line}"); console.log("last")'`
  return runWith(leaves(command, {}, seen), Effect.gen(function* () {
    const { say, said } = yield* world()
    yield* say("go")
    yield* said("Back: ended well")
    expect(seen[0]!.length).toBeLessThan(4_500)
    expect(seen[0]).toContain("last\n</output>")
    expect(seen[0]!.split("<output>")[1]).not.toContain("first")
  }))
}, 30_000)

test("the screen reads what it prints while it runs: no text when nothing is new, and only the last part of a long one", () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-wait-"))
  const go = join(dir, "go")
  const script = join(dir, "say.js")
  writeFileSync(script, `console.log("one"); const t = setInterval(() => { if (!require("fs").existsSync(${JSON.stringify(go)})) return; clearInterval(t); for (let i = 0; i < 400; i++) console.log("line " + i) }, 20)`)
  return runWith(leaves(`${process.platform === "win32" ? "& " : ""}'${process.execPath}' '${script}'`), Effect.gen(function* () {
    const { runtime, say, said, only } = yield* world()
    yield* say("go")
    yield* until(() => Effect.flatMap(only, (w) => (w ? Effect.map(runtime.waitTail(w.id), (o) => o.text === "one\n" || o.text === "one\r\n") : Effect.succeed(false))), 1500)
    const { id } = yield* only
    const first = yield* runtime.waitTail(id)
    expect(first).toMatchObject({ cut: false, kept: true })
    expect(yield* runtime.waitTail(id, first.size)).toEqual({ size: first.size, text: null, cut: false, kept: true })
    WAITS.shownMax = 1_000
    writeFileSync(go, "")
    yield* said("Back: ended well")
    const last = yield* runtime.waitTail(id, first.size)
    expect(last.cut).toBe(true)
    expect(last.size).toBeGreaterThan(3_000)
    expect(last.text!.length).toBeLessThanOrEqual(1_000)
    expect(last.text!.split(/\r?\n/)[0]).toMatch(/^line \d+$/) // a whole line
    expect(last.text!.trimEnd()).toEndWith("line 399")
    expect(yield* runtime.waitTail("gone")).toEqual({ size: 0, text: "", cut: false, kept: false })
  })).finally(() => rmSync(dir, { recursive: true, force: true }))
}, 30_000)

test("past what the file keeps, the screen still sees the last lines while it runs", () => {
  WAITS.fileMax = 500
  const command = `${process.platform === "win32" ? "& " : ""}'${process.execPath}' -e 'for (let i = 0; i < 400; i++) console.log("line " + i); setTimeout(() => {}, 60000)'`
  return runWith(leaves(command), Effect.gen(function* () {
    const { runtime, say, only } = yield* world()
    yield* say("go")
    yield* until(() => Effect.flatMap(only, (w) => (w ? Effect.map(runtime.waitTail(w.id), (o) => o.text!.trimEnd().endsWith("line 399")) : Effect.succeed(false))), 1500)
    const { id } = yield* only
    const said = yield* runtime.waitTail(id)
    expect(said.text).toStartWith("line 0")
    expect(said.text).toContain("[… not kept …]")
    expect((yield* runtime.waitTail(id, said.size)).text).toBeNull()
    yield* runtime.stopWait(id)
  }))
}, 30_000)

// The agent's own sandbox: what its shell can't reach, this can't either.
const reach = reachOf(join(tmpdir(), "zorel-rt"), "c", "a")
const boxed = (network: boolean, cwd: string, script: string) => {
  const box = commandBox({ cwd, reach, network })!
  const r = Bun.spawnSync([...box, "/bin/sh", "-c", script], { cwd })
  return r.stdout.toString() + r.stderr.toString()
}
test.skipIf(!commandBox({ cwd: tmpdir(), reach, network: false }))("in its sandbox: writes in the folder, not in the home; no way out to the network, but its own localhost works", () => {
  const cwd = mkdtempSync(join(tmpdir(), "zorel-wait-"))
  const outside = join(homedir(), `zorel-wait-${crypto.randomUUID()}`)
  writeFileSync(outside, "private")
  const probe = join(cwd, "probe.js")
  writeFileSync(probe, `
    const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("own") })
    console.log(await (await fetch("http://127.0.0.1:" + s.port)).text())
    console.log(await fetch("http://1.1.1.1", { signal: AbortSignal.timeout(3000) }).then(() => "out", (e) => (e.name === "TimeoutError" ? "timeout" : "no way out")))
    process.exit(0)`)
  try {
    expect(boxed(false, cwd, "echo in > here && cat here")).toContain("in")
    // A closed home is an empty one on Linux: what is written there is gone with the sandbox.
    expect(boxed(false, cwd, `cat '${outside}'; echo changed > '${outside}'`)).not.toContain("private")
    expect(readFileSync(outside, "utf8")).toBe("private")
    const net = boxed(false, cwd, `'${process.execPath}' '${probe}'`)
    expect(net).toContain("own")
    expect(net).toContain("no way out")
  } finally {
    rmSync(cwd, { recursive: true, force: true })
    rmSync(outside, { force: true })
  }
}, 30_000)
