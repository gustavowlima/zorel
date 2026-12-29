import { expect, test } from "bun:test"
import { Effect, FileSystem, Layer, Sink, Stream } from "effect"
import { FetchHttpClient } from "effect/http"
import { type ChildProcess, ChildProcessSpawner } from "effect/process"
import { makeMachine } from "./system"

// The real Machine over a pretend file system and pretend processes: what it writes and what it runs.
type Command = { readonly args: ReadonlyArray<string>; readonly env: Record<string, string | undefined> }
const machine = (files: Map<string, string>, ran: Command[], says: (args: ReadonlyArray<string>) => string = () => "") => {
  const fs = FileSystem.layerNoop({
    exists: (p) => Effect.succeed(files.has(p)),
    makeDirectory: () => Effect.void,
    remove: () => Effect.void,
    chmod: () => Effect.void,
    readFileString: (p) => Effect.succeed(files.get(p) ?? ""),
    writeFileString: (p, text) => Effect.sync(() => void files.set(p, text))
  })
  const spawner = Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make((command) => {
      const { args, options } = command as ChildProcess.StandardCommand
      ran.push({ args: args as string[], env: (options.env ?? {}) as Command["env"] })
      return Effect.succeed(
        ChildProcessSpawner.makeHandle({
          pid: ChildProcessSpawner.ProcessId(1),
          exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
          exitStatus: Effect.succeed({ _tag: "Exited" as const, code: ChildProcessSpawner.ExitCode(0) }),
          isRunning: Effect.succeed(false),
          kill: () => Effect.void,
          unref: Effect.succeed(Effect.void),
          stdin: Sink.drain,
          stdout: Stream.make(new TextEncoder().encode(says(args as string[]))),
          stderr: Stream.empty,
          all: Stream.empty,
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty
        })
      )
    })
  )
  return <A, E>(work: (m: Effect.Success<typeof makeMachine>) => Effect.Effect<A, E>) =>
    Effect.runPromise(Effect.flatMap(makeMachine, work).pipe(Effect.provide(Layer.mergeAll(fs, spawner, FetchHttpClient.layer))))
}

test("an update keeps what a person added to zorel.env, exactly, and Zorel's own values are written anew", async () => {
  const added = ['# mine', 'ZOREL_MCP_URL=https://mcp.example.com', 'ZOREL_FOLDER_ROOTS="/srv/a b:/srv/$x"', "HTTPS_PROXY=http://u:p=q@proxy:1 "]
  const files = new Map([["/etc/zorel/zorel.env", `# Written by Zorel's setup (old).\nZOREL_PUBLIC_URL=https://old.example.com\n${added.join("\n")}\n`]])
  const run = machine(files, [])
  await run((m) => m.startDirect("https://z.example.com", "en"))
  const written = files.get("/etc/zorel/zorel.env")!
  expect(written).toEndWith(`NODE_ENV=production\n${added.join("\n")}\n`)
  expect(written.match(/^ZOREL_PUBLIC_URL=.*$/gm)).toEqual(["ZOREL_PUBLIC_URL=https://z.example.com"])
  expect(written.match(/^# Written by/gm)).toHaveLength(1)
  await run((m) => m.startDirect("https://z.example.com", "en"))
  expect(files.get("/etc/zorel/zorel.env")).toBe(written)
})

test("a new container keeps the old one's added ZOREL_ settings, never the image's, and names no value in its command", async () => {
  const image = ["PATH=/usr/bin", "ZOREL_VERSION=1", "ZOREL_HOME=/data"]
  const old = [...image, "ZOREL_PUBLIC_URL=https://old.example.com", "ZOREL_MCP_URL=https://mcp.example.com", 'ZOREL_ALLOWED_ORIGINS="a=$b"', "OTHER=1"]
  const ran: Command[] = []
  const run = machine(new Map(), ran, (args) => (args.includes("{{.Image}}") ? "sha256:old" : args[0] === "image" ? JSON.stringify(image) : args[0] === "inspect" ? JSON.stringify(old) : ""))
  await run((m) => m.runContainer("https://z.example.com", "new", "en", "zorel-old"))
  const started = ran.find((c) => c.args[0] === "run")!
  const given = started.args.filter((_, i) => started.args[i - 1] === "-e")
  expect(given.filter((a) => !a.includes("="))).toEqual(["ZOREL_MCP_URL", "ZOREL_ALLOWED_ORIGINS"])
  expect(given).toContain("ZOREL_PUBLIC_URL=https://z.example.com")
  expect(given.some((a) => /^(PATH|OTHER|ZOREL_VERSION|ZOREL_HOME)\b/.test(a))).toBe(false)
  expect(started.env.ZOREL_MCP_URL).toBe("https://mcp.example.com")
  expect(started.env.ZOREL_ALLOWED_ORIGINS).toBe('"a=$b"')
  expect(started.args.join(" ")).not.toContain("mcp.example.com")
  expect(started.args.at(-1)).toBe("new")
})
