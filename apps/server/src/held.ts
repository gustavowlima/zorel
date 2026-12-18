// Test only. Something that lives in a scope, held open until the test stops it.
import { Effect, Exit, Scope } from "effect"

export async function held<A, E>(make: Effect.Effect<A, E, Scope.Scope>): Promise<{ value: A; stop: () => Promise<void> }> {
  const scope = Scope.makeUnsafe()
  return { value: await Effect.runPromise(Scope.provide(make, scope)), stop: () => Effect.runPromise(Scope.close(scope, Exit.void)) }
}
