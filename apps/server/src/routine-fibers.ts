// The fibers a routine run starts (flows, deliveries) outlive the request that started them, but not the server: they run in
// the scope of the layer that provides this. RoutineScheduler provides it, so a shutdown interrupts them, and `recover`
// resumes a flow at boot. Its own module, so flows.ts can name it without importing the scheduler.
import { Context, Effect, type Fiber, Layer } from "effect"

export class RoutineFibers extends Context.Service<RoutineFibers, { readonly spawn: <A, E, R>(work: Effect.Effect<A, E, R>) => Effect.Effect<Fiber.Fiber<A, E>, never, R> }>()("RoutineFibers") {
  // Forks into the scope of the layer that builds it: the scheduler's, or a test's own layer scope.
  static readonly layer = Layer.effect(RoutineFibers, Effect.map(Effect.scope, (scope) => ({ spawn: <A, E, R>(work: Effect.Effect<A, E, R>) => Effect.forkIn(work, scope) })))
}
