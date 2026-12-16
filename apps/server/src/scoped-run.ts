// Fire-and-forget bridges for callbacks that are not effects (socket handlers, panel listeners, the Yjs doors): what they
// start is a fiber of the enclosing scope, so it is interrupted when that scope closes (a socket's request, a layer)
// instead of outliving it.
import { Cache, Duration, Effect, Fiber, type Scope } from "effect"

// Runs `work` as a fiber of `scope` and returns the fiber: the caller can await or interrupt it, and its failure is the
// caller's to handle.
export const runForkIn = (scope: Scope.Scope) => <A, E>(work: Effect.Effect<A, E>): Fiber.Fiber<A, E> => Fiber.runIn(Effect.runFork(work), scope)

/** The same for the enclosing scope, with what it was given (its logger, which masks secrets). */
export const scopedFork = Effect.gen(function* () {
  const scope = yield* Effect.scope
  const run = Effect.runForkWith(yield* Effect.context<never>())
  return <A, E>(work: Effect.Effect<A, E>): Fiber.Fiber<A, E> => Fiber.runIn(run(work), scope)
})

// Failures are ignored: the callers have nobody to tell.
export const scopedRun = Effect.map(Effect.scope, (scope) => {
  const fork = runForkIn(scope)
  return (work: Effect.Effect<void, unknown>): void => void fork(Effect.ignore(work))
})

/** For work someone asks for and may not wait for (an install): it goes on in the enclosing scope when they leave. */
export const staysRunning = Effect.map(Effect.scope, (scope) => <A, E, R>(work: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => Effect.flatMap(Effect.forkIn(work, scope), Fiber.join))

/** The same, one at a time for each key: asking again while one is under way waits for that one. Nothing is kept after. */
export const sharedRun = <Key, A, E, R>(work: (key: Key) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const stays = yield* staysRunning
    const under = yield* Cache.makeWith(work, { capacity: Number.POSITIVE_INFINITY, timeToLive: () => Duration.zero })
    return (key: Key) => stays(Cache.get(under, key))
  })
