import { describe, expect, test } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { Effect, Fiber, Stream } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { acpConfinement, acpRun, commandFor, kindOf, lineOfLocations, opencodeEnv, permission } from "./acp"
import type { EngineEvent } from "../engines"
import { gone } from "./fixtures/programs"
import { seatbeltProfile } from "./seatbelt"
import { bwrapArgs } from "./bwrap"
import { confinement, gitCommonDir, reachOf, real, within } from "./fs-scope"

const runTurn = <A, E>(turn: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>) => Effect.runPromise(Effect.provide(turn, BunServices.layer))
const REACH = reachOf(join(tmpdir(), "zorel-acp-data"), "c", undefined)
// Each later path must never be a folder holding an earlier one: applied in order (Seatbelt's last match, bubblewrap's
// mounts), the narrowest rule wins.
const inOrder = (paths: ReadonlyArray<string>) => paths.every((p, i) => paths.slice(i + 1).every((later) => later === p || !within(later, p)))

test("a tool call's line: the first location that gives one; none when no location has a line", () => {
  expect(lineOfLocations([{ path: "/w/a.ts" }, { path: "/w/b.ts", line: 42 }, { path: "/w/c.ts", line: 7 }])).toEqual({ line: 42 })
  expect(lineOfLocations([{ path: "/w/a.ts" }])).toEqual({})
  expect(lineOfLocations(undefined)).toEqual({})
})

describe("acp", () => {
  test("maps ACP tool kinds to step kinds", () => {
    expect([kindOf("read"), kindOf("edit"), kindOf("move"), kindOf("execute"), kindOf("fetch"), kindOf("think")]).toEqual(["read", "edit", "edit", "run", "search", "tool"])
  })
  test("allows once unless access is ask", () => {
    const options = [{ optionId: "a", kind: "allow_always" }, { optionId: "o", kind: "allow_once" }, { optionId: "r", kind: "reject_once" }]
    expect(permission(options, "workspace")).toEqual({ outcome: { outcome: "selected", optionId: "o" } })
    expect(permission(options, "ask")).toEqual({ outcome: { outcome: "cancelled" } })
    expect(permission([{ optionId: "r", kind: "reject_once" }], "full")).toEqual({ outcome: { outcome: "cancelled" } })
  })
})

describe("acp confinement", () => {
  test("full runs as is; others run in bubblewrap on Linux, and are refused where there's no sandbox", () => {
    const t = { args: ["acp"], access: "full" as const, cwd: "/tmp", state: [], reach: REACH }
    expect(commandFor("/bin/oc", t, "linux", null)).toEqual(["/bin/oc", "acp"])
    expect(commandFor("/bin/oc", { ...t, access: "workspace" }, "linux", null)).toBeUndefined() // bwrap not installed
    expect(commandFor("/bin/oc", { ...t, access: "workspace" }, "win32", null)).toBeUndefined()
    const linux = commandFor("/bin/oc", { ...t, access: "workspace" }, "linux", "/usr/bin/bwrap")!
    expect(linux.slice(0, 5)).toEqual(["/usr/bin/bwrap", "--ro-bind", "/", "/", "--dev"])
    expect(linux.slice(-3)).toEqual(["--", "/bin/oc", "acp"])
  })
  test("the chat folder is writable only in workspace; the CLI's state and the agent's own folder at both", () => {
    const cwd = mkdtempSync(join(tmpdir(), "acp-"))
    const t = { cwd, state: [".opencode-x", resolve("/data/accounts/a1")], reach: REACH }
    const work = acpConfinement("/bin/oc", { ...t, access: "workspace" }, "/Users/someone").write
    expect(work).toContain(realpathSync.native(cwd))
    expect(work).toContain(resolve("/Users/someone/.opencode-x")) // D:\Users\… on Windows
    const ask = acpConfinement("/bin/oc", { ...t, access: "ask" }, "/Users/someone").write
    expect(ask).not.toContain(realpathSync.native(cwd))
    expect(ask).toContain(resolve("/data/accounts/a1")) // an account's own folder (absolute) stays where it is
    expect(ask).toContain(real(REACH.workDir))
  })
  // The Seatbelt profile is macOS-only and written with POSIX paths: on Windows "/Users/someone" resolves to a drive path, so there is nothing to compare.
  test.skipIf(process.platform === "win32")("the Seatbelt profile closes writes first, then applies every rule a folder before what it holds", () => {
    const box = confinement({ cwd: "/Users/someone", reach: reachOf("/Users/someone/.zorel", "c", undefined), access: "workspace", home: "/Users/someone" })
    const lines = seatbeltProfile(box).split("\n")
    expect(lines.slice(0, 3)).toEqual(["(version 1)", "(allow default)", "(deny file-write*)"])
    const paths = lines.flatMap((l) => [...l.matchAll(/\(subpath "([^"]+)"\)/g)].map((m) => m[1]!))
    expect(inOrder(paths)).toBe(true)
    // The reviewer's case: the project at ~ is opened before ~/.ssh and ~/.zorel are closed, so they stay closed.
    expect(lines.indexOf('(allow file-read-data (subpath "/Users/someone"))')).toBeLessThan(lines.indexOf('(deny file-read-data (subpath "/Users/someone/.ssh"))'))
    expect(lines.indexOf('(deny file-read-data (subpath "/Users/someone/.zorel"))')).toBeLessThan(lines.indexOf('(allow file-write* (subpath "/Users/someone/.zorel/agent-work/chat-c"))'))
    expect(lines.at(-1)).toContain('(literal "/dev/null")')
  })
  test("in bubblewrap the home and the data folder are hidden and the project, the agent's folder and the tools bound back, in order", () => {
    const home = mkdtempSync(join(tmpdir(), "zorel-bwrap-home-"))
    const cwd = join(home, "app")
    const data = join(home, ".zorel")
    const reach = reachOf(data, "c", "a1")
    for (const d of [cwd, reach.workDir, join(home, ".ssh"), join(home, ".bun")]) mkdirSync(d, { recursive: true })
    writeFileSync(join(home, ".netrc"), "x")
    try {
      const mounts = (args: string[]) => args.slice(args.indexOf("/proc") + 1, args.indexOf("--die-with-parent")).flatMap((a, i, all) => (a.startsWith("--") ? [[a, all[i + (a === "--tmpfs" ? 1 : 2)]!] as const] : []))
      const normal = mounts(bwrapArgs("/usr/bin/bwrap", confinement({ cwd, reach, access: "workspace", home })))
      const at = (flag: string, path: string) => normal.findIndex(([f, p]) => f === flag && p === realpathSync.native(path))
      expect(at("--tmpfs", home)).toBeGreaterThanOrEqual(0)
      expect(at("--tmpfs", data)).toBeGreaterThan(at("--tmpfs", home))
      expect(at("--bind", cwd)).toBeGreaterThan(at("--tmpfs", home))
      expect(at("--ro-bind", join(home, ".bun"))).toBeGreaterThan(at("--tmpfs", home))
      expect(at("--bind", reach.workDir)).toBeGreaterThan(at("--tmpfs", data))
      expect(normal).toContainEqual(["--ro-bind", realpathSync.native(join(home, ".netrc"))]) // a hidden file: /dev/null over it
      expect(inOrder(normal.map(([, p]) => p))).toBe(true)
      // The project at ~: no tmpfs over the home, and the credentials hidden after the project is bound.
      const ancestor = mounts(bwrapArgs("/usr/bin/bwrap", confinement({ cwd: home, reach, access: "workspace", home })))
      const at2 = (flag: string, path: string) => ancestor.findIndex(([f, p]) => f === flag && p === realpathSync.native(path))
      expect(at2("--tmpfs", home)).toBe(-1)
      expect(at2("--tmpfs", join(home, ".ssh"))).toBeGreaterThan(at2("--bind", home))
      expect(at2("--tmpfs", data)).toBeGreaterThan(at2("--bind", home))
      expect(inOrder(ancestor.map(([, p]) => p))).toBe(true)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
  // macOS (Seatbelt), or Linux with bubblewrap installed.
  test.skipIf(process.platform !== "darwin" && !(process.platform === "linux" && Bun.which("bwrap")))("the sandbox blocks reads in the home and the data folder, and keeps the project, the agent's folder and tools", () => {
    const home = homedir()
    const cwd = mkdtempSync(join(home, ".zorel-acp-cwd-"))
    const sibling = mkdtempSync(join(home, ".zorel-acp-sibling-"))
    const data = mkdtempSync(join(home, ".zorel-acp-data-"))
    const work = join(data, "agent-work", "a1")
    mkdirSync(work, { recursive: true })
    try {
      writeFileSync(join(cwd, "mine"), "1")
      writeFileSync(join(sibling, "secret"), "2")
      writeFileSync(join(data, "db"), "3")
      writeFileSync(join(work, "note"), "4")
      const script = `cat ${cwd}/mine && cat ${work}/note && touch ${work}/new && ls /usr/bin/env; cat ${sibling}/secret; cat ${data}/db`
      const cmd = commandFor("/bin/sh", { args: ["-c", script], access: "workspace", cwd, state: [], reach: { dataDir: data, workDir: work, filesDir: join(data, "attachments", "c") } })!
      const r = Bun.spawnSync(cmd)
      const out = r.stdout.toString()
      expect(out).toContain("1")
      expect(out).toContain("4")
      expect(out).not.toContain("2")
      expect(out).not.toContain("3")
      expect(existsSync(join(work, "new"))).toBe(true) // the agent's folder is writable
    } finally {
      for (const d of [cwd, sibling, data]) rmSync(d, { recursive: true, force: true })
    }
  })
  // The reviewer's reproduction, on the real Seatbelt with a fake home under /private/tmp (darwin only).
  test.skipIf(process.platform !== "darwin")("Seatbelt: a project holding the home can't read its .ssh or Zorel's data; a normal project reads its own files, not a symlink out", () => {
    const home = mkdtempSync("/private/tmp/zorel-fake-home-")
    const data = join(home, ".zorel")
    const reach = reachOf(data, "c", "a1")
    const project = join(home, "my project") // a path with a space
    for (const d of [join(home, ".ssh"), reach.workDir, project, join(home, "other")]) mkdirSync(d, { recursive: true })
    writeFileSync(join(home, ".ssh", "id_rsa"), "SSHKEY")
    writeFileSync(join(data, "zorel.db"), "DBROWS")
    writeFileSync(join(home, "notes.txt"), "HOMENOTE")
    writeFileSync(join(home, "other", "secret"), "OTHERPROJ")
    writeFileSync(join(project, "mine.txt"), "MINE")
    symlinkSync(join(home, ".ssh"), join(project, "keys"))
    symlinkSync(join(project, "mine.txt"), join(project, "alias.txt"))
    const run = (cwd: string, script: string) => {
      const cmd = commandFor("/bin/sh", { args: ["-c", script], access: "workspace", cwd, state: [], reach }, "darwin", null, home)!
      return Bun.spawnSync(cmd, { cwd }).stdout.toString()
    }
    try {
      // The project at the (fake) home: its own files yes, .ssh and Zorel's data no, not even to write.
      const ancestor = run(home, `cat "${home}/notes.txt"; cat "${home}/.ssh/id_rsa"; cat "${data}/zorel.db"; ls "${home}/.ssh"; echo x > "${home}/.ssh/authorized_keys"; echo ok > "${reach.workDir}/w" && cat "${reach.workDir}/w"`)
      expect(ancestor).toContain("HOMENOTE")
      expect(ancestor).not.toContain("SSHKEY")
      expect(ancestor).not.toContain("id_rsa")
      expect(ancestor).not.toContain("DBROWS")
      expect(ancestor).toContain("ok")
      expect(existsSync(join(home, ".ssh", "authorized_keys"))).toBe(false)
      // A normal project (with a space in its path): its files and a symlink that stays inside, never one out.
      const normal = run(project, `cat "${project}/mine.txt"; cat "${project}/alias.txt"; cat "${project}/keys/id_rsa"; cat "${home}/other/secret"; cat "${home}/notes.txt"`)
      expect(normal.match(/MINE/g)?.length).toBe(2)
      expect(normal).not.toContain("SSHKEY")
      expect(normal).not.toContain("OTHERPROJ")
      expect(normal).not.toContain("HOMENOTE")
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
  test("a worktree's main .git is writable; a .git file the agent wrote (gitdir: /etc/x) adds nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "acp-git-"))
    try {
      const git = (...a: string[]) => Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: join(dir, "repo") })
      Bun.spawnSync(["git", "init", "-q", "repo"], { cwd: dir })
      git("commit", "-q", "--allow-empty", "-m", "x")
      git("worktree", "add", "-q", join(dir, "wt"))
      expect(gitCommonDir(join(dir, "wt"))).toBe(realpathSync.native(join(dir, "repo", ".git")))
      expect(gitCommonDir(join(dir, "repo"))).toBeUndefined() // .git is a folder: a normal repo, nothing to add
      for (const forged of ["gitdir: /etc/x", "gitdir: /usr/x", `gitdir: ${join(dir, "repo", ".git", "worktrees", "other")}`]) {
        writeFileSync(join(dir, "wt", ".git"), forged)
        expect(gitCommonDir(join(dir, "wt"))).toBeUndefined()
        expect(confinement({ cwd: join(dir, "wt"), reach: REACH, access: "workspace" }).write).not.toContain("/")
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  // macOS (Seatbelt), or Linux with bubblewrap installed.
  test.skipIf(process.platform !== "darwin" && !(process.platform === "linux" && Bun.which("bwrap")))("the sandbox blocks writes outside the roots", () => {
    const cwd = mkdtempSync(join(tmpdir(), "acp-"))
    const outside = mkdtempSync(join(homedir(), ".zorel-acp-test-"))
    try {
      const cmd = commandFor("/bin/sh", { args: ["-c", `touch ${cwd}/in && touch ${outside}/out`], access: "workspace", cwd, state: [], reach: REACH })!
      const r = Bun.spawnSync(cmd)
      expect(r.exitCode).not.toBe(0)
      expect(existsSync(join(cwd, "in"))).toBe(true)
      expect(existsSync(join(outside, "out"))).toBe(false)
    } finally {
      rmSync(outside, { recursive: true })
    }
  })
})

describe("opencode as the API-key harness", () => {
  test("the key stays in the environment; the config names the model; locals get their URL", () => {
    const env = opencodeEnv("openrouter", "anthropic/claude-sonnet", { key: "sk-1", baseURL: "https://openrouter.ai/api/v1" })
    const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT!)
    expect(config.model).toBe("openrouter/anthropic/claude-sonnet")
    expect(config.provider.openrouter.options).toEqual({ apiKey: "{env:ZOREL_PROVIDER_KEY}" })
    expect(env.ZOREL_PROVIDER_KEY).toBe("sk-1")
    expect(env.OPENCODE_CONFIG_CONTENT).not.toContain("sk-1")
    const local = JSON.parse(opencodeEnv("ollama", "qwen3", { baseURL: "http://localhost:11434/v1" }).OPENCODE_CONFIG_CONTENT!)
    expect(local.provider.ollama).toEqual({ npm: "@ai-sdk/openai-compatible", name: "ollama", options: { baseURL: "http://localhost:11434/v1" }, models: { qwen3: { name: "qwen3" } } })
  })
})

// An ACP agent in a few lines: asks permission once, then says what it got.
const FAKE_AGENT = `#!/usr/bin/env bun
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n")
let buf = ""
for await (const chunk of process.stdin) {
  buf += chunk
  const lines = buf.split("\\n")
  buf = lines.pop()
  for (const line of lines.filter(Boolean)) {
    const m = JSON.parse(line)
    if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } })
    else if (m.method === "session/new") send({ id: m.id, result: { sessionId: "s" } })
    else if (m.method === "session/prompt") {
      globalThis.prompt = m.id
      send({ id: 99, method: "session/request_permission", params: { toolCall: { kind: "execute", title: "rm -rf build" }, options: [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }] } })
    } else if (m.id === 99) {
      send({ method: "session/update", params: { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: JSON.stringify(m.result.outcome) } } } })
      send({ id: globalThis.prompt, result: { stopReason: "end_turn" } })
    }
  }
}
`
describe("acp at Ask first", () => {
  test.skipIf(process.platform !== "darwin" && !(process.platform === "linux" && Bun.which("bwrap")))("a permission request becomes the approval card; its answer goes back to the agent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "acp-ask-"))
    const bin = join(dir, "fake-acp")
    writeFileSync(bin, FAKE_AGENT)
    chmodSync(bin, 0o755)
    const cards: string[] = []
    const turn = (ok: boolean) =>
      runTurn(Stream.runCollect(acpRun({ bin, args: [], model: "default", cwd: dir, reach: REACH, prompt: "go", access: "ask", approve: (r) => Effect.sync(() => {
            cards.push(`${r.kind}: ${r.summary}`)
            return ok
          }) })))
    const text = (events: ReadonlyArray<{ type: string; delta?: string }>) => events.filter((e) => e.type === "text").map((e) => e.delta).join("")
    expect(text(await turn(true))).toContain('"optionId":"yes"')
    expect(text(await turn(false))).toContain('"outcome":"cancelled"')
    expect(cards).toEqual(["command: rm -rf build", "command: rm -rf build"])
    rmSync(dir, { recursive: true, force: true })
  }, 30_000)
  test.skipIf(process.platform !== "darwin" && !(process.platform === "linux" && Bun.which("bwrap")))("a chat with no project works in a folder nobody made yet: the agent starts there", async () => {
    const dir = mkdtempSync(join(tmpdir(), "acp-cwd-"))
    const bin = join(dir, "fake-acp")
    writeFileSync(bin, FAKE_AGENT)
    chmodSync(bin, 0o755)
    const cwd = join(dir, "runs", "chat-1")
    expect(existsSync(cwd)).toBe(false)
    const events = await runTurn(Stream.runCollect(acpRun({ bin, args: [], model: "default", cwd, reach: REACH, prompt: "go", access: "ask", approve: () => Effect.succeed(true) })))
    expect(events.some((e) => e.type === "error")).toBe(false)
    expect(existsSync(cwd)).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  }, 30_000)
})

// An agent that streams a whole turn. By prompt: "die" exits midway, "hang" waits (and asks for a permission first),
// "flood" writes 3000 chunks; any other is a thought, a command with its result, words and the turn's tokens.
const STREAMING_AGENT = `#!/usr/bin/env bun
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\\n")
const update = (u) => send({ method: "session/update", params: { update: u } })
const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } })
for await (const line of console) {
  const m = JSON.parse(line)
  if (m.method === "initialize") send({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { mcpCapabilities: { http: true } } } })
  else if (m.method === "session/new") send({ id: m.id, result: { sessionId: "s" } })
  else if (m.method === "session/set_model") send({ id: m.id, error: { code: -32601, message: "no such method" } })
  else if (m.method === "session/prompt") {
    const text = m.params.prompt[0].text
    if (text === "refuse") {
      send({ id: m.id, error: { code: 1, message: "please login" } })
      continue
    }
    say("pid " + process.pid)
    if (text === "die") {
      console.error("boom")
      process.exit(3)
    }
    if (text === "hang") {
      send({ id: 99, method: "session/request_permission", params: { toolCall: { kind: "execute", title: "rm -rf build" }, options: [{ optionId: "yes", kind: "allow_once" }] } })
      continue
    }
    if (text === "flood") for (let i = 0; i < 3000; i++) say(i + ",")
    update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "hm" } })
    update({ sessionUpdate: "tool_call", toolCallId: "t1", kind: "execute", title: "git status", locations: [{ path: "/w/a.ts", line: 4 }] })
    update({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed", content: [{ content: { text: "clean" } }] })
    say("done")
    send({ id: m.id, result: { stopReason: "end_turn", usage: { inputTokens: 7, outputTokens: 3, cachedReadTokens: 2 } } })
  }
}
`
describe.skipIf(process.platform === "win32")("acp: a turn", () => {
  const dir = mkdtempSync(join(tmpdir(), "acp-turn-"))
  const bin = join(dir, "fake-acp")
  writeFileSync(bin, STREAMING_AGENT)
  chmodSync(bin, 0o755)
  const run = (prompt: string, approve: () => Effect.Effect<boolean> = () => Effect.succeed(true)) => acpRun({ bin, args: [], model: "m1", cwd: dir, reach: REACH, prompt, access: "full", gatewayUrl: "http://127.0.0.1:9/mcp", approve })
  const collect = (prompt: string) => runTurn(Stream.runCollect(run(prompt)))
  const pidOf = (events: ReadonlyArray<EngineEvent>) => Number(/^pid (\d+)$/.exec(events[0]?.type === "text" ? events[0].delta : "")?.[1])

  test("its events come whole and in order, and the agent is gone after it", async () => {
    const events = await collect("hi")
    const step = { id: "t1", kind: "run", title: "Run git", detail: "git status" } as const
    expect(events.slice(1)).toEqual([
      { type: "thinking" },
      { type: "step", step: { ...step, files: ["/w/a.ts"], line: 4, status: "running", output: "" } },
      { type: "step", step: { ...step, files: [], status: "ok", output: "clean" } },
      { type: "text", delta: "done" },
      { type: "done", usage: { inputTokens: 7, outputTokens: 3, cachedTokens: 2 } }
    ])
    expect(await gone(pidOf(events))).toBe(true)
  }, 30_000)
  test("a burst longer than any buffer arrives whole, even to a slow reader", async () => {
    const events = await runTurn(Stream.runCollect(run("flood").pipe(Stream.tap((e) => (e.type === "text" && e.delta.endsWith("00,") ? Effect.sleep("5 millis") : Effect.void)))))
    expect(events.flatMap((e) => (e.type === "text" ? [e.delta] : [])).slice(1, -1)).toEqual(Array.from({ length: 3000 }, (_, i) => `${i},`))
    expect(events.at(-1)!.type).toBe("done")
  }, 30_000)
  test("an agent that dies midway fails the turn with what it wrote to stderr; one that refuses, with its words", async () => {
    const died = await collect("die")
    expect(died.at(-1)).toEqual({ type: "error", message: `${bin} exited (code 3).\nboom`, failure: { reason: "unavailable" } })
    expect(died).toHaveLength(2)
    expect(await collect("refuse")).toEqual([{ type: "error", message: `${bin}: please login`, failure: { reason: "auth" } }])
    expect(await runTurn(Stream.runCollect(acpRun({ bin: "no-such-agent", args: [], model: "default", cwd: dir, reach: REACH, prompt: "x", access: "full" })))).toEqual([{ type: "error", message: "no-such-agent is not installed or not on the PATH.", failure: { reason: "unavailable" } }])
  }, 30_000)
  test("Stop ends it at once with a permission still asked, and the agent is gone", async () => {
    const events: EngineEvent[] = []
    const fiber = Effect.runFork(Effect.provide(Stream.runForEach(run("hang", () => Effect.never), (e) => Effect.sync(() => void events.push(e))), BunServices.layer))
    while (!events.length) await Bun.sleep(10)
    const at = Date.now()
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(Date.now() - at).toBeLessThan(1500)
    expect(await gone(pidOf(events))).toBe(true)
  }, 30_000)
})
