// Recall by meaning (spec 003): a small sentence model run on this computer (all-MiniLM-L6-v2, 384 dimensions,
// 8-bit, ~23 MB, downloaded once to <dataDir>/models). Facts' vectors live in memory and are computed in the
// background; a turn never waits for the model: until it's ready, or for a fact not processed yet, this source adds
// nothing. ponytail: in memory, recomputed after each start (~1.3 ms per fact); store them if start-up at 10k+
// facts asks for it.
import { join } from "node:path"
import { Effect, Semaphore } from "effect"

const MODEL = "Xenova/all-MiniLM-L6-v2"
type Embed = (texts: string[]) => Promise<Float32Array[]> // the model library's own shape: a promise

let embed: Embed | undefined
const loading = Semaphore.makeUnsafe(1) // one load at a time; whoever asks meanwhile waits for it
const index = new Map<string, { text: string; vector: Float32Array }>() // fact id → its vector and the text it came from
const queue = new Map<string, string>() // fact id → text waiting for a vector
const draining = Semaphore.makeUnsafe(1)

const load = Effect.fnUntraced(function* (dataDir: string) {
  const { pipeline, env } = yield* Effect.tryPromise(() => import("@huggingface/transformers"))
  env.cacheDir = join(dataDir, "models")
  const extractor = yield* Effect.tryPromise(() => pipeline("feature-extraction", MODEL, { dtype: "q8" }))
  embed = (texts) =>
    extractor(texts, { pooling: "mean", normalize: true }).then((out) => {
      const dim = out.dims.at(-1)!
      const data = out.data as Float32Array
      return texts.map((_, i) => data.slice(i * dim, (i + 1) * dim))
    })
  yield* Effect.logInfo("recall by meaning is on", { model: MODEL })
  yield* drain
})

// Loads the model (download on first use): run it in the background. A failure leaves recall without this source.
export const startVectors = (dataDir: string): Effect.Effect<void> =>
  Effect.suspend(() => (embed ? Effect.void : load(dataDir))).pipe(
    Effect.catch((e) => Effect.logWarning("recall by meaning is off: the local model didn't load", { error: String(e.cause) })),
    loading.withPermits(1)
  )

// Tests and benchmarks: a given embedder (undefined: none).
export function setEmbedder(fn: Embed | undefined) {
  embed = fn
  index.clear()
  queue.clear()
}
export const vectorsReady = () => embed !== undefined

// Facts whose vector is missing or stale go to the background queue.
export const ensure = (facts: ReadonlyArray<{ id: string; text: string }>): Effect.Effect<void> =>
  Effect.suspend(() => {
    for (const f of facts) if (index.get(f.id)?.text !== f.text) queue.set(f.id, f.text)
    return drain
  })
// Ends when every queued fact has its vector (benchmarks).
export const settled: Effect.Effect<void> = Effect.suspend(() => (embed && queue.size ? Effect.andThen(Effect.sleep("10 millis"), settled) : Effect.void))

const batches = Effect.gen(function* () {
  while (queue.size && embed) {
    const model = embed
    const batch = [...queue].slice(0, 32)
    const vectors = yield* Effect.tryPromise(() => model(batch.map(([, t]) => t)))
    if (embed !== model) continue // another model since: these vectors don't compare with its own
    batch.forEach(([id, text], i) => {
      if (queue.get(id) === text) queue.delete(id)
      index.set(id, { text, vector: vectors[i]! })
    })
  }
}).pipe(
  Effect.catchCause((c) => {
    queue.clear()
    return Effect.logWarning("recall by meaning: a batch failed", { error: String(c) })
  })
)

// Empties the queue in a fiber of its own, one at a time: the turn that queued a fact may end first.
const drain: Effect.Effect<void> = Effect.suspend(() => (embed && queue.size ? Effect.asVoid(Effect.forkDetach(draining.withPermits(1)(batches))) : Effect.void))

// The facts closest in meaning to the question, best first: at most k, cosine ≥ min. Facts without a current vector
// are skipped (and queued). Empty when the model isn't ready or fails: the other sources still answer.
export const nearest = <F extends { id: string; text: string }>(question: string, facts: ReadonlyArray<F>, k: number, min: number): Effect.Effect<F[]> =>
  Effect.gen(function* () {
    const model = embed
    if (!model || !question.trim() || !facts.length) return []
    yield* ensure(facts)
    const [q] = yield* Effect.tryPromise(() => model([question]))
    const scored: Array<[F, number]> = []
    for (const f of facts) {
      const v = index.get(f.id)
      if (!v || v.text !== f.text) continue
      let s = 0
      for (let i = 0; i < v.vector.length; i++) s += v.vector[i]! * q![i]!
      if (s >= min) scored.push([f, s])
    }
    return scored.sort((a, b) => b[1] - a[1]).slice(0, k).map(([f]) => f)
  }).pipe(Effect.catch((e) => Effect.as(Effect.logWarning("recall by meaning: the question failed", { error: String(e.cause) }), [])))
