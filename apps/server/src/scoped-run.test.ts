import { expect, test } from "bun:test"
import { Cache, Duration, Effect, Fiber } from "effect"
import { staysRunning } from "./scoped-run.ts"

test("an install goes on when whoever asked leaves, and asking again joins it", async () => {
  let started = 0
  const joined = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const stays = yield* staysRunning
        const installs = yield* Cache.makeWith((_id: string) => Effect.delay(Effect.sync(() => "done"), "100 millis").pipe((work) => Effect.andThen(Effect.sync(() => void started++), work)), { capacity: 1, timeToLive: () => Duration.zero })
        const first = yield* Effect.forkChild(stays(Cache.get(installs, "a")))
        yield* Effect.sleep("20 millis")
        yield* Fiber.interrupt(first)
        return yield* stays(Cache.get(installs, "a"))
      })
    )
  )
  expect(joined).toBe("done")
  expect(started).toBe(1)
})
