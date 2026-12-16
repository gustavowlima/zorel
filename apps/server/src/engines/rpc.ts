// JSON-RPC over a program's stdio, one JSON object per line: Codex's app-server, and ACP agents (jsonrpc: "2.0"). It
// lives in the caller's scope: closing that ends the program and all it started, and fails what still waits on it.
// Both directions hold back instead of piling up: a request waits for the program to take it, and a notification nobody
// takes stops the reading, so the program waits too.
import { Cause, Data, Deferred, Effect, Fiber, Queue, Stream } from "effect"
import { ChildProcess } from "effect/process"
import { exitNumber, lastWords, lines, whyNotRun } from "../command.ts"

// biome-ignore lint/suspicious/noExplicitAny: a message's shape is the other program's; each reader checks the fields it uses
export type Json = Record<string, any>

/** `gone`: the program ended or never started, and the message says so by name; otherwise it answered with an error, or didn't answer. */
export class RpcError extends Data.TaggedError("RpcError")<{ readonly message: string; readonly gone?: boolean }> {}

interface RpcOptions {
  readonly name: string
  readonly cwd: string
  readonly env: Record<string, string | undefined>
  readonly jsonrpc?: boolean
  readonly timeoutMs?: number // of a request; none: as long as the program lives
  readonly onNotification?: (method: string, params: Json) => Effect.Effect<void>
  // The program's own requests (approvals): what it gets back; undefined: not supported. Each runs on its own, so one
  // waiting on a person holds nothing else.
  readonly onRequest?: (method: string, params: Json) => Effect.Effect<Json | undefined>
}

const OUTBOX = 64
const encoder = new TextEncoder()

export const openRpc = Effect.fnUntraced(function* (command: ReadonlyArray<string>, o: RpcOptions) {
  const scope = yield* Effect.scope
  const pending = new Map<number, Deferred.Deferred<Json | undefined, RpcError>>()
  const ended = yield* Deferred.make<string>()
  const outbox = yield* Queue.bounded<Uint8Array>(OUTBOX)
  let exited: string | undefined
  let stderr = ""
  let last = 0

  const end = (reason: string) =>
    Effect.suspend(() => {
      if (exited) return Effect.void
      exited = reason
      for (const answer of pending.values()) Deferred.doneUnsafe(answer, Effect.fail(new RpcError({ message: reason, gone: true })))
      pending.clear()
      return Effect.andThen(Queue.shutdown(outbox), Deferred.succeed(ended, reason))
    })
  yield* Effect.addFinalizer(() => end(`${o.name} exited (closed).`)) // closed under a request: it fails, it doesn't hang

  const [bin = "", ...args] = command
  const child = yield* ChildProcess.make(bin, args, { cwd: o.cwd, env: o.env, stdin: Stream.fromQueue(outbox), forceKillAfter: "1 second" }).pipe(
    Effect.mapError((e) => new RpcError({ message: `${o.name} couldn't start: ${whyNotRun(e)}`, gone: true }))
  )

  const write = (m: Json) => Effect.asVoid(Queue.offer(outbox, encoder.encode(`${JSON.stringify(o.jsonrpc ? { jsonrpc: "2.0", ...m } : m)}\n`)))

  const answer = (id: unknown, method: string, params: Json) =>
    Effect.suspend(() => o.onRequest?.(method, params) ?? Effect.succeed(undefined)).pipe(
      Effect.map((result) => (result === undefined ? { id, error: { code: -32601, message: `Zorel does not handle ${method}` } } : { id, result })),
      Effect.catchCause((cause) => {
        const e = Cause.squash(cause)
        return Effect.as(Effect.logWarning(`${o.name}: couldn't answer ${method}`, cause), { id, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } })
      }),
      Effect.flatMap(write)
    )

  const dispatch = (line: string): Effect.Effect<void> => {
    let m: Json
    try {
      m = JSON.parse(line)
    } catch {
      return Effect.void // not ours to interpret (e.g. a stray log line)
    }
    if (m.id === undefined) return m.method ? (o.onNotification?.(m.method, m.params ?? {}) ?? Effect.void) : Effect.void
    if (m.method !== undefined) return Effect.asVoid(Effect.forkIn(answer(m.id, m.method, m.params ?? {}), scope))
    const waiting = pending.get(m.id)
    if (!waiting) return Effect.void
    pending.delete(m.id)
    return Effect.asVoid(m.error ? Deferred.fail(waiting, new RpcError({ message: m.error.message ?? JSON.stringify(m.error) })) : Deferred.succeed(waiting, m.result))
  }

  const errors = yield* lastWords(child.stderr).pipe(
    Effect.tap((text) => Effect.sync(() => {
      stderr = text.trim().split("\n").slice(-5).join("\n")
    })),
    Effect.forkScoped
  )
  const reading = yield* Stream.runForEach(lines(child.stdout), (line) => (line.trim() ? dispatch(line) : Effect.void)).pipe(
    Effect.catchCause((cause) => {
      const e = Cause.squash(cause)
      return end(`${o.name}: ${e instanceof Error ? e.message : String(e)}`)
    }),
    Effect.forkScoped
  )
  // What it wrote last gets a moment to arrive (something it started may hold its output open: not forever).
  yield* child.exitStatus.pipe(
    Effect.tap(() => Effect.timeoutOption(Fiber.awaitAll([errors, reading]), "300 millis")),
    Effect.flatMap((status) => end(`${o.name} exited (code ${exitNumber(status)}).${stderr ? `\n${stderr}` : ""}`)),
    Effect.catch((e) => end(`${o.name}: ${e.message}`)),
    Effect.forkScoped
  )

  return {
    pid: Number(child.pid),
    /** Why it's gone, once it is. */
    exited: () => exited,
    /** Waits until it's gone: the reason. */
    ended: Deferred.await(ended),
    request: (method: string, params: unknown, timeoutMs = o.timeoutMs): Effect.Effect<Json | undefined, RpcError> =>
      Effect.suspend(() => {
        if (exited) return Effect.fail(new RpcError({ message: exited, gone: true }))
        const id = ++last
        const waiting = Deferred.makeUnsafe<Json | undefined, RpcError>()
        pending.set(id, waiting)
        const asked = Effect.andThen(write({ id, method, params }), Deferred.await(waiting))
        return Effect.ensuring(
          timeoutMs ? Effect.timeoutOrElse(asked, { duration: timeoutMs, orElse: () => Effect.fail(new RpcError({ message: `${o.name} didn't answer ${method} in ${timeoutMs / 1000}s.` })) }) : asked,
          Effect.sync(() => pending.delete(id))
        )
      }),
    notify: (method: string, params?: unknown) => write(params === undefined ? { method } : { method, params }),
    /** Ends the program; the caller's scope stays, and what waits on it fails. */
    kill: Effect.ignore(child.kill({ forceKillAfter: "1 second" }))
  }
})
export type Rpc = Effect.Success<ReturnType<typeof openRpc>>
