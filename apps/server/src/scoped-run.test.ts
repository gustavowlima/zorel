import { expect, test } from "bun:test"
import { Effect, Fiber } from "effect"
import { sharedRun } from "./scoped-run.ts"

test("an install goes on when whoever asked leaves, and asking again joins it", async () => {
  let started = 0
  const joined = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const installs = yield* sharedRun((_id: string) => Effect.delay(Effect.sync(() => "done"), "100 millis").pipe((work) => Effect.andThen(Effect.sync(() => void started++), work)))
        const first = yield* Effect.forkChild(installs("a"))
        yield* Effect.sleep("20 millis")
        yield* Fiber.interrupt(first)
        return yield* installs("a")
      })
    )
  )
  expect(joined).toBe("done")
  expect(started).toBe(1)
})
