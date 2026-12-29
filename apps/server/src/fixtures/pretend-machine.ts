import { BunServices } from "@effect/platform-bun"
import type { ServerUpdate } from "@zorel/contracts"
import { Deferred, Effect, type FileSystem, Layer } from "effect"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Installed } from "../setup/plan"
import type { Release } from "../setup/release"
import { Machine, SetupFailed } from "../setup/system"

// A pretend machine with Docker: its containers by name (the image each runs, and whether it is on), and what each
// image does to the database as it starts.
export const installed: Installed = { method: "docker", access: "proxy", url: "https://z.example.com", language: "en", image: "new" }
export function pretend(starts: { readonly up: boolean; readonly slow?: boolean } = { up: true }) {
  const root = mkdtempSync(join(tmpdir(), "zorel-machine-"))
  const data = join(root, "data")
  mkdirSync(data)
  writeFileSync(join(data, "zorel.db"), "old data")
  const on = new Map<string, { image: string; running: boolean }>([["zorel", { image: "old", running: true }]])
  const started = Deferred.makeUnsafe<void>()
  const replaced: Array<string | undefined> = [] // the container each new one takes its settings from
  const ok = (out = "") => ({ ok: true, out })
  const no = { ok: false, out: "no such container" }
  const docker: Record<string, (args: ReadonlyArray<string>) => { ok: boolean; out: string }> = {
    volume: () => ok(data),
    inspect: ([name = ""]) => (on.has(name) ? ok() : no),
    stop: (a) => (on.has(a.at(-1)!) ? (on.set(a.at(-1)!, { ...on.get(a.at(-1)!)!, running: false }), ok()) : no),
    start: ([name = ""]) => (on.has(name) ? (on.set(name, { ...on.get(name)!, running: true }), ok()) : no),
    rename: ([from = "", to = ""]) => {
      const c = on.get(from)
      if (!c || on.has(to)) return no
      on.delete(from)
      on.set(to, c)
      return ok()
    }
  }
  // What was asked, what it says of itself, and what the release and its program are (setup/auto.ts).
  const update = { asked: false, told: [] as ServerUpdate[], saved: { ...installed } as Installed, pulled: [] as string[], enabled: 0, release: undefined as Release | undefined, apply: (_image: string): Effect.Effect<unknown, unknown, Machine | FileSystem.FileSystem> => Effect.void, service: Effect.void as Effect.Effect<unknown, unknown, Machine | FileSystem.FileSystem> }
  const exec = ([program = "", verb = "", ...args]: ReadonlyArray<string>): Effect.Effect<{ ok: boolean; out: string }> =>
    program === "sync" ? Effect.succeed(ok()) : program === "docker" ? Effect.sync(() => docker[verb]!(args)) : Effect.suspend(() => (program === "systemctl" ? update.service : update.apply(args.at(-1)!))).pipe(Effect.provide(layer), Effect.as(ok()), Effect.orDie)
  const machine = {
    backup: join(root, "backup"),
    run: exec,
    must: (cmd: ReadonlyArray<string>) => Effect.flatMap(exec(cmd), (r) => (r.ok ? Effect.succeed(r.out) : Effect.fail(new SetupFailed({ reason: cmd.join(" ") })))),
    dropContainer: (name: string) => Effect.sync(() => void on.delete(name)),
    runContainer: (_url: string, image: string, _language: string, old?: string) =>
      Effect.sync(() => {
        replaced.push(old)
        on.set("zorel", { image, running: true })
        writeFileSync(join(data, "zorel.db"), "ruined")
        Deferred.doneUnsafe(started, Effect.void as never)
      }),
    waitUp: () => Effect.suspend(() => (on.get("zorel")?.image === "old" || starts.up ? Effect.succeed({ needsOwner: false }) : starts.slow ? Effect.never : Effect.succeed(undefined))),
    lastLogs: () => Effect.succeed("boom"),
    placeProgram: () => Effect.die("not here"),
    startDirect: () => Effect.die("not here"),
    ownEnv: Effect.die("not here"),
    alone: Effect.void,
    installed: Effect.sync(() => update.saved),
    saveInstall: (i: Installed) => Effect.sync(() => void (update.saved = i)),
    askUpdate: () => Effect.sync(() => void (update.asked = true)),
    takeRequest: () => Effect.sync(() => { const was = update.asked; update.asked = false; return was }),
    told: Effect.sync(() => update.told.at(-1)),
    tell: (s: Omit<ServerUpdate, "at">) => Effect.sync(() => void update.told.push({ ...s, at: 1 })),
    latestRelease: Effect.suspend(() => (update.release ? Effect.succeed(update.release) : Effect.fail(new SetupFailed({ reason: "the release isn't signed by Zorel" })))),
    fetchBundle: () => Effect.succeed("/work"),
    dropBundle: Effect.void,
    pullExact: (image: string) => Effect.sync(() => void update.pulled.push(image)),
    enableUpdates: () => Effect.sync(() => ++update.enabled > 0)
  }
  const layer: Layer.Layer<Machine | BunServices.BunServices> = Layer.provideMerge(Layer.succeed(Machine, machine as never), BunServices.layer)
  const db = () => readFileSync(join(data, "zorel.db"), "utf8")
  return { root, on, started, replaced, db, data, update, journal: join(root, "backup", "swapping"), do: <A, E>(work: Effect.Effect<A, E, Machine | BunServices.BunServices>) => Effect.runPromise(Effect.provide(work, layer)), layer }
}
