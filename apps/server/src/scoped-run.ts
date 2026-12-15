// A fire-and-forget bridge for callbacks that are not effects (socket handlers, panel listeners): what it starts is a fiber of
// the enclosing scope, so it is interrupted when that scope closes (a socket's request, a layer) instead of outliving it.
// Failures are ignored: the callers have nobody to tell.
import { Effect, Fiber } from "effect"

export const scopedRun = Effect.map(Effect.scope, (scope) => (work: Effect.Effect<void, unknown>): void => void Fiber.runIn(Effect.runFork(Effect.ignore(work)), scope))
