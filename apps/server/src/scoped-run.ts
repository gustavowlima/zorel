// Fire-and-forget bridges for callbacks that are not effects (socket handlers, panel listeners, the Yjs doors): what they
// start is a fiber of the enclosing scope, so it is interrupted when that scope closes (a socket's request, a layer)
// instead of outliving it.
import { Effect, Fiber, type Scope } from "effect"

// Runs `work` as a fiber of `scope` and returns the fiber: the caller can await or interrupt it, and its failure is the
// caller's to handle.
export const runForkIn = (scope: Scope.Scope) => <A, E>(work: Effect.Effect<A, E>): Fiber.Fiber<A, E> => Fiber.runIn(Effect.runFork(work), scope)

// Failures are ignored: the callers have nobody to tell.
export const scopedRun = Effect.map(Effect.scope, (scope) => {
  const fork = runForkIn(scope)
  return (work: Effect.Effect<void, unknown>): void => void fork(Effect.ignore(work))
})

/** For work someone asks for and may not wait for (an install): it goes on in the enclosing scope when they leave. */
export const staysRunning = Effect.map(Effect.scope, (scope) => <A, E, R>(work: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => Effect.flatMap(Effect.forkIn(work, scope), Fiber.join))
