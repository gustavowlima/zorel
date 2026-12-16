// Recall by meaning with given embedders: a failure adds nothing and is tried again, a swapped model keeps no old vectors.
import { afterEach, expect, test } from "bun:test"
import { Effect } from "effect"
import { ensure, nearest, setEmbedder, settled } from "./vectors.ts"

afterEach(() => setEmbedder(undefined))
const facts = [{ id: "a", text: "one" }, { id: "b", text: "two" }]
const ids = (found: ReadonlyArray<{ id: string }>) => found.map((f) => f.id)
const ones = (texts: string[]) => Promise.resolve(texts.map(() => Float32Array.of(1)))

test("a model that fails adds nothing to the recall, and works again when it does", () => {
  let broken = true
  setEmbedder((texts) => (broken ? Promise.reject(new Error("no memory")) : ones(texts)))
  return Effect.runPromise(Effect.gen(function* () {
    expect(yield* nearest("q", facts, 5, 0)).toEqual([])
    yield* settled
    broken = false
    yield* ensure(facts)
    yield* settled
    expect(ids(yield* nearest("q", facts, 5, 0))).toEqual(["a", "b"])
  }))
})

test("the queue goes on when the turn that filled it ends, and a swapped model's late vectors are dropped", () => {
  const late = Promise.withResolvers<Float32Array[]>()
  setEmbedder(() => late.promise)
  return Effect.runPromise(Effect.gen(function* () {
    yield* ensure(facts)
    yield* Effect.sleep("5 millis") // the old model has the batch
    setEmbedder(ones)
    yield* ensure([facts[0]!])
    late.resolve([Float32Array.of(9), Float32Array.of(9)])
    yield* settled
    expect(ids(yield* nearest("q", facts, 5, 0))).toEqual(["a"]) // b was never given to this model
  }))
})
