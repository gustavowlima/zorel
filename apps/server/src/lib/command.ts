// A program run to its end, with what it printed: the one way to do it with Effect's processes. It lives in the caller's
// scope: interrupted, the program and all it started end too.
import { Data, Effect, type PlatformError, Stream } from "effect"
import type { ChildProcess, ChildProcessSpawner } from "effect/process"
import { constants } from "node:os"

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

/** What a thrown value says. */
export const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))
/** Why a program couldn't run, without its arguments (they may carry a whole prompt). */
export const whyNotRun = (e: PlatformError.PlatformError): string => (e.reason.cause instanceof Error ? e.reason.cause.message : e.message)

/** A shell's number for how a program ended: its exit code, or 128 and the signal that ended it. */
export const exitNumber = (status: ChildProcessSpawner.ExitStatus): number => (status._tag === "Exited" ? status.code : 128 + (constants.signals[status.signal as keyof typeof constants.signals] ?? 0))

export class LineTooLong extends Data.TaggedError("LineTooLong")<{ readonly message: string }> {}
const LINE_MAX = 16 * 1024 * 1024

/** A program's output line by line (without "\n"), the last one even without its newline. A line past LINE_MAX characters fails it. */
export const lines = <E, R>(bytes: Stream.Stream<Uint8Array, E, R>): Stream.Stream<string, E | LineTooLong, R> =>
  Stream.decodeText(bytes).pipe(
    Stream.mapAccumEffect(
      () => "",
      (rest, chunk) => {
        const parts = chunk.split("\n")
        parts[0] = rest + parts[0]
        const left = parts.pop()!
        return left.length > LINE_MAX ? Effect.fail(new LineTooLong({ message: `a line longer than ${LINE_MAX} characters` })) : Effect.succeed([left, parts] as const)
      },
      { onHalt: (rest) => (rest ? [rest] : []) }
    )
  )

const TAIL_MAX = 8000
/** The end of what a program writes until it stops (its stderr, for an error message); the rest isn't kept. */
export const lastWords = <E, R>(bytes: Stream.Stream<Uint8Array, E, R>): Effect.Effect<string, never, R> =>
  Stream.runFold(Stream.decodeText(bytes), () => "", (kept, chunk) => (kept + chunk).slice(-TAIL_MAX)).pipe(
    Effect.catch((e) => Effect.as(Effect.logWarning("couldn't read what a program wrote", e), "")) // the error it would explain is told without it
  )
