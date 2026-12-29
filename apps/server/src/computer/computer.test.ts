import { expect, test } from "bun:test"
import { mkdirSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunServices } from "@effect/platform-bun"
import { Deferred, Effect, Fiber, Layer } from "effect"
import { DataDir } from "#server/storage/data-dir"
import { checkFolder, clipOutput, Computers, containerName, detectEngine, folderName, formatRun, makeComputers, makeRunner, mountOf, problemOf, type Runner, runArgs } from "./computer"

const found = (...args: Parameters<typeof detectEngine>) => Effect.runPromise(detectEngine(...args))
// The service over a pretend engine, for the length of one test.
const withComputers = <A, E>(runner: Runner, f: (c: typeof Computers.Service) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.scoped(Effect.flatMap(makeComputers(Effect.succeed(runner)), f)).pipe(Effect.provide(Layer.merge(BunServices.layer, DataDir.layer(mkdtempSync(join(tmpdir(), "zorel-data-")))))))
const said = (stdout = "", code = 0) => ({ code, stdout, stderr: "" })

test("the engine: Podman when it works, Docker when only it does, else what the person has to do", async () => {
  const runner =
    (answers: Record<string, { code: number; stderr?: string }>): Runner =>
    (bin) => Effect.succeed({ code: answers[bin]!.code, stdout: "", stderr: answers[bin]!.stderr ?? "" })
  expect(await found(runner({ podman: { code: 0 }, docker: { code: 0 } }))).toEqual({ engine: "podman", problem: null })
  expect(await found(runner({ podman: { code: -1, stderr: "Executable not found (ENOENT)" }, docker: { code: 0 } }))).toEqual({ engine: "docker", problem: null })
  expect((await found(runner({ podman: { code: 125, stderr: "Cannot connect to Podman. Please verify your connection… podman machine start" }, docker: { code: -1, stderr: "ENOENT" } }))).problem).toContain("podman machine start")
  expect((await found(runner({ podman: { code: -1, stderr: "ENOENT" }, docker: { code: 1, stderr: "Cannot connect to the Docker daemon at unix:///var/run/docker.sock" } }))).problem).toContain("not running")
  expect((await found(runner({ podman: { code: -1, stderr: "ENOENT" }, docker: { code: -1, stderr: "ENOENT" } }))).problem).toContain("podman.io")
  expect(problemOf("docker", "permission denied while trying to connect to the docker.sock")).toContain("docker group")
})

test("Podman is always the engine when installed: a stopped machine is started, never replaced by Docker", async () => {
  const calls: string[] = []
  // `podman info` fails until `podman machine start` ran; Docker works all along.
  let started = false
  const run: Runner = (bin, args) => Effect.sync(() => {
    calls.push(`${bin} ${args.slice(0, 2).join(" ")}`)
    if (bin === "docker") return { code: 0, stdout: "", stderr: "" }
    if (args[0] === "machine") {
      started = true
      return { code: 0, stdout: "", stderr: "" }
    }
    return started ? { code: 0, stdout: "arm64", stderr: "" } : { code: 125, stdout: "", stderr: "Error: unable to connect to Podman socket: connection refused" }
  })
  expect(await found(run, "darwin")).toEqual({ engine: "podman", problem: null })
  expect(calls).toEqual(["podman info --format", "podman machine start", "podman info --format"]) // Docker never asked
  // The machine won't start: say so, still no Docker in its place.
  const stuck: Runner = (bin, args) => Effect.succeed(bin === "docker" ? { code: 0, stdout: "", stderr: "" } : args[0] === "machine" ? { code: 125, stdout: "", stderr: "Error: podman-machine-default: VM does not exist" } : { code: 125, stdout: "", stderr: "Cannot connect to Podman" })
  const r = await found(stuck, "darwin")
  expect(r.engine).toBeNull()
  expect(r.problem).toContain("podman machine init")
})

test("only a folder inside home can be lent: not home itself, hidden ones, system settings or Zorel's data", () => {
  const home = mkdtempSync(join(tmpdir(), "zorel-home-"))
  for (const d of ["code/app", ".ssh", "Library/Keys", "zorel-data"]) mkdirSync(join(home, d), { recursive: true })
  const check = (p: string) => checkFolder(join(home, p), { home, dataDir: join(home, "zorel-data") })
  expect(check("code/app")).toBeNull()
  expect(checkFolder(home, { home, dataDir: "/x" })).toContain("inside the home folder")
  expect(check(".ssh")).toContain("settings and credentials")
  expect(check("Library/Keys")).toContain("settings and credentials")
  expect(check("zorel-data")).toContain("Zorel's own data")
  expect(check("missing")).toContain("doesn't exist")
  expect(folderName("/Users/me/My App!")).toBe("my-app")
})

test("container arguments: local-only ports, the lent folder read-only when asked, keep-id for rootless Podman on Linux", () => {
  const base = { name: "zorel-abc-agent-proj", install: "abc", agentId: "agent", work: "/data/work", lents: [{ path: "/home/me/app", readOnly: true }] }
  const mac = runArgs({ ...base, engine: "podman", platform: "darwin" })
  expect(mac).toContain("type=bind,src=/home/me/app,dst=/projects/app,readonly")
  expect(mac).toContain("no-new-privileges")
  expect(mac).toContain("127.0.0.1::5173")
  expect(mac).not.toContain("--userns=keep-id:uid=0,gid=0")
  expect(runArgs({ ...base, engine: "podman", platform: "linux" })).toContain("--userns=keep-id:uid=0,gid=0")
  expect(runArgs({ ...base, engine: "docker", platform: "linux" })).not.toContain("--userns=keep-id:uid=0,gid=0")
  expect(runArgs({ ...base, engine: "docker", lents: [] }).some((a) => a.includes("/projects"))).toBe(false)
  expect(containerName("/data/a", "agent-123456789", null)).not.toBe(containerName("/data/b", "agent-123456789", null)) // two installs never share
  // A writable repo keeps its .git read-only (host git runs its hooks and config); the mount is labeled so a change of
  // folder or level makes the container again.
  const repo = mkdtempSync(join(tmpdir(), "zorel-repo-"))
  mkdirSync(join(repo, ".git"))
  const rw = runArgs({ ...base, engine: "docker", lents: [{ path: repo, readOnly: false }] })
  expect(rw).toContain(`type=bind,src=${join(repo, ".git")},dst=/projects/${folderName(repo)}/.git,readonly`)
  // A folder with ":" in its name stays one mount.
  expect(runArgs({ ...base, engine: "docker", lents: [{ path: "/home/me/a:b", readOnly: false }] })).toContain("type=bind,src=/home/me/a:b,dst=/projects/a-b")
  expect(rw).toContain(`zorel.mount=${mountOf([{ path: repo, readOnly: false }])}`)
  expect(mountOf([{ path: repo, readOnly: true }])).not.toBe(mountOf([{ path: repo, readOnly: false }]))
  // Several folders lent: each its own mount; two with the same name don't collide; the label doesn't depend on order.
  const two = runArgs({ ...base, engine: "docker", lents: [{ path: "/home/me/app", readOnly: false }, { path: "/home/me/work/app", readOnly: true }] })
  expect(two).toContain("type=bind,src=/home/me/app,dst=/projects/app")
  expect(two).toContain("type=bind,src=/home/me/work/app,dst=/projects/app-2,readonly")
  expect(mountOf([{ path: "/a", readOnly: true }, { path: "/b", readOnly: false }])).toBe(mountOf([{ path: "/b", readOnly: false }, { path: "/a", readOnly: true }]))
})

test("command output keeps its start and, mostly, its end; a timeout says how to run long things", () => {
  const long = `${"a".repeat(50)}${"m".repeat(1000)}${"z".repeat(50)}`
  const clipped = clipOutput(long, 200)
  expect(clipped.startsWith("a".repeat(40))).toBe(true)
  expect(clipped.endsWith("z".repeat(50))).toBe(true)
  expect(formatRun({ code: 124, stdout: "", stderr: "" }, 30)).toContain("went past 30 s")
  expect(formatRun({ code: 137, stdout: "", stderr: "", late: true }, 30)).toContain("went past 30 s") // killed from outside
  expect(formatRun({ code: 0, stdout: "\u001b[32mok\u001b[0m\n", stderr: "" }, 30)).toBe("exit code 0\n--- stdout ---\nok")
})

test("erase takes an agent id, never a path", () =>
  withComputers(() => Effect.succeed(said()), (c) =>
    Effect.gen(function* () {
      expect((yield* Effect.flip(c.erase(".."))).message).toContain("Not an agent id")
      expect((yield* Effect.flip(c.workFolder("../x"))).message).toContain("Not an agent id")
    })
  ))

test("one computer is set up once, however many tools ask for it together, and is seen while it is", () => {
  const calls: string[] = []
  let made = false
  const gate = Deferred.makeUnsafe<void>()
  const runner: Runner = (_bin, args) =>
    Effect.gen(function* () {
      const [verb = ""] = args
      calls.push(verb === "exec" ? `exec ${args.at(-1)}` : verb)
      if (verb === "inspect") return made ? said("true|none") : said("", 1)
      if (verb === "run") {
        yield* Deferred.await(gate)
        made = true
      }
      return said(verb === "ps" ? "" : "ok")
    })
  return withComputers(runner, (c) =>
    Effect.gen(function* () {
      const call = c.call({ agentId: "agent-1", projectId: null, lents: [] }, "computer_run", { command: "ls" })
      const both = yield* Effect.forkChild(Effect.all([call, call], { concurrency: "unbounded" }))
      while (!calls.includes("run")) yield* Effect.sleep("5 millis")
      expect(yield* c.state("agent-1")).toEqual({ state: "starting", problem: null })
      yield* Deferred.succeed(gate, undefined)
      const answers = yield* Fiber.join(both)
      expect(answers.map((a) => JSON.stringify(a)).every((a) => a.includes("exit code 0"))).toBe(true)
      expect(calls.filter((x) => x === "run")).toHaveLength(1)
      expect(calls.filter((x) => x === "exec ls")).toHaveLength(2)
      expect((yield* c.state("agent-1")).state).toBe("off") // nothing is being set up any more
      expect(calls).not.toContain("stop")
    })
  ).then(() => expect(calls.at(-1)).toBe("stop")) // it goes with the server
})

test("a command that went past its time keeps what it had said; one that isn't there says so; a cancelled one ends", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const run = yield* makeRunner
      expect(yield* run("sh", ["-c", "echo first; sleep 30"], { timeout: "500 millis" })).toEqual({ code: -1, stdout: "first\n", stderr: "", late: true })
      expect(yield* run("cat", [], { stdin: "typed" })).toMatchObject({ code: 0, stdout: "typed" })
      expect((yield* run("zorel-no-such-engine", [])).stderr).toContain("ENOENT")
      const at = performance.now()
      const fiber = yield* Effect.forkChild(run("sleep", ["30"]))
      yield* Effect.sleep("100 millis")
      yield* Fiber.interrupt(fiber)
      expect(performance.now() - at).toBeLessThan(5000)
    }).pipe(Effect.provide(BunServices.layer))
  ))
