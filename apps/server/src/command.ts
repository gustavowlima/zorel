// A program run to its end, with what it printed: the one way to do it with Effect's processes. It lives in the caller's
// scope: interrupted, the program and all it started end too.
import { Effect, type PlatformError, Stream } from "effect"
import type { ChildProcess, ChildProcessSpawner } from "effect/process"

export interface Ran {
  readonly code: number
  readonly out: string
  readonly err: string
}

export const runToEnd = (command: ChildProcess.Command): Effect.Effect<Ran, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.gen(function* () {
    const child = yield* command
    const text = (s: typeof child.stdout) => Stream.mkString(Stream.decodeText(s))
    const [out, err, code] = yield* Effect.all([text(child.stdout), text(child.stderr), child.exitCode], { concurrency: "unbounded" })
    return { code, out, err }
  }).pipe(Effect.scoped)
