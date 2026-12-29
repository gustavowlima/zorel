// The tool ports backed by one Rooms: write needs edit and shows presence, read needs view, a turn's hold ends with the turn.
import { afterAll, expect, test } from "bun:test"
import type { AccessLevel } from "@zorel/contracts/artifacts"
import { Effect, Exit, Fiber, Scope } from "effect"
import type { TurnToolCtx } from "../turn-tools/context"
import { agentTools } from "./agent-tools"
import { makeRooms, type RoomsDeps } from "./rooms"

const scope = Scope.makeUnsafe()
afterAll(() => Effect.runPromise(Scope.close(scope, Exit.void)))
const level = { v: "edit" as AccessLevel }
const cuts: Array<string | undefined> = []
const rooms = Effect.runSync(
  makeRooms({
    kindOf: (id) => Effect.succeed(id === "a1" ? "document" : undefined),
    level: () => Effect.succeed(level.v),
    fromSnapshot: () => Effect.void,
    empty: () => new Uint8Array(),
    current: () => Effect.succeed(undefined),
    load: () => Effect.succeed({ state: undefined, updates: [] }),
    append: () => Effect.succeed(1),
    compact: () => Effect.void,
    cut: (_id, _kind, _doc, _by, runId) => Effect.sync(() => (cuts.push(runId), cuts.length)),
    identity: () => Effect.succeed({ name: "Robo" }),
    idleMs: 60_000,
    maxDirtyMs: 60_000,
    compactEvery: 200
  } satisfies RoomsDeps).pipe(Effect.provideService(Scope.Scope, scope))
)
const ctx = (turn: string) => ({ agent: { id: "bot" }, chat: { id: "c1" }, person: "ana", row: { id: turn } }) as unknown as TurnToolCtx
const tools = agentTools(rooms)
const run = <A, E>(work: Effect.Effect<A, E>) => Effect.runPromise(Effect.result(work))

test("a write opens a session with the run id; presence shows and clears; finishing the turn cuts the end version and unloads", async () => {
  const opened = await run(tools.docs.open(ctx("t1"), "a1", "write"))
  expect(opened._tag).toBe("Success")
  await Effect.runPromise(tools.docs.presence(ctx("t1"), "a1", { target: "s1", action: "editing" }))
  expect(cuts).toEqual(["t1"]) // the start version
  await Effect.runPromise(tools.finishTurn("t1"))
  expect(cuts).toEqual(["t1", "t1"])
  expect(rooms.open).toBe(0)
})

test("view access reads and cannot write; an unknown artifact is not found", async () => {
  level.v = "view"
  expect((await run(tools.docs.open(ctx("t2"), "a1", "read")))._tag).toBe("Success")
  const refusal = (r: Awaited<ReturnType<typeof run>>) => (r._tag === "Failure" ? (r.failure as { message: string }).message : undefined)
  expect(refusal(await run(tools.docs.open(ctx("t2"), "a1", "write")))).toBe("That artifact is view-only for you: you cannot change it.")
  expect(refusal(await run(tools.docs.open(ctx("t2"), "nope", "read")))).toBe("That artifact was not found, or you may not open it.")
  const boardRead = await run(Effect.scoped(tools.boards.open(ctx("t2"), "a1", false)))
  expect(boardRead._tag).toBe("Success")
  await Effect.runPromise(tools.finishTurn("t2"))
  expect(rooms.open).toBe(0)
})

test("a turn stopped while one artifact was opening lets its other holds go all the same", async () => {
  level.v = "edit"
  const opening: string[] = []
  const held = { ...rooms, agent: (who: never, id: string, run: string) => (id === "stuck" ? Effect.andThen(Effect.sync(() => void opening.push(id)), Effect.never) : rooms.agent(who, id, run)) }
  const own = agentTools(held as unknown as typeof rooms)
  const stuck = Effect.runFork(own.docs.open(ctx("t3"), "stuck", "write"))
  expect(opening).toEqual(["stuck"])
  expect((await run(own.docs.open(ctx("t3"), "a1", "write")))._tag).toBe("Success")
  expect(rooms.open).toBe(1)
  await Effect.runPromise(Fiber.interrupt(stuck))
  await Effect.runPromise(own.finishTurn("t3"))
  expect(rooms.open).toBe(0)
})
