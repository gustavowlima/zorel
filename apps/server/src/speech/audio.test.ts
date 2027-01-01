import { expect, test } from "bun:test"
import { Effect, Stream } from "effect"
import { chunked, type Chunk, durationMs, fixtureFrames, fixtureSource, makeChunker, SAMPLE_RATE } from "./audio"

const speak = (at: number, ms: number, who: string | null = null) => fixtureFrames(at, ms, 0.3, who)
const quiet = (at: number, ms: number, who: string | null = null) => fixtureFrames(at, ms, 0, who)
const run = (frames: ReturnType<typeof speak>) => Effect.runPromise(Stream.runCollect(chunked(fixtureSource(frames))).pipe(Effect.map((c) => [...c])))
const ms = (c: Chunk) => [Math.round(c.startMs), Math.round(c.endMs)]

test("a chunk ends at a pause once it is long enough, never at a fixed number of seconds", async () => {
  // 7 s of speech, a 500 ms pause, 4 s more: the first chunk is cut inside the pause, the rest is flushed at the end.
  const chunks = await run([...speak(0, 7000), ...quiet(7000, 500), ...speak(7500, 4000)])
  expect(chunks).toHaveLength(2)
  expect(chunks[0]!.endMs).toBeGreaterThanOrEqual(7000)
  expect(chunks[0]!.endMs).toBeLessThanOrEqual(7500)
  expect(ms(chunks[1]!)[0]).toBeGreaterThanOrEqual(7000)
  expect(chunks[0]!.hardCut).toBe(false)
  expect(chunks[0]!.samples.length).toBe(Math.round((SAMPLE_RATE * (chunks[0]!.endMs - chunks[0]!.startMs)) / 1000))
})

test("a pause before 6 s does not cut: short phrases stay together", async () => {
  const chunks = await run([...speak(0, 2000), ...quiet(2000, 600), ...speak(2600, 2000)])
  expect(chunks).toHaveLength(1)
})

test("without any pause it cuts at 20 s and repeats a little of the tail", async () => {
  const chunks = await run(speak(0, 26_000))
  expect(chunks.length).toBe(2)
  expect(chunks[0]!.hardCut).toBe(true)
  expect(durationMs(chunks[0]!.samples)).toBeLessThanOrEqual(20_020)
  expect(chunks[1]!.startMs).toBeLessThan(chunks[0]!.endMs) // the overlap
})

test("a long run cuts at its last pause rather than mid-word", async () => {
  const chunks = await run([...speak(0, 15_000), ...quiet(15_000, 200), ...speak(15_200, 8000)])
  expect(chunks[0]!.hardCut).toBe(false)
  expect(chunks[0]!.endMs).toBeGreaterThanOrEqual(15_000)
  expect(chunks[0]!.endMs).toBeLessThanOrEqual(15_300)
})

test("a new speaker ends the previous speaker's chunk; the label travels with it", async () => {
  const chunks = await run([...speak(0, 3000, "Ana"), ...speak(3000, 3000, "Bia")])
  expect(chunks.map((c) => c.speaker)).toEqual(["Ana", "Bia"])
  expect(chunks[0]!.endMs).toBeLessThanOrEqual(3000)
})

test("silence alone makes no chunk and does not pile up in memory", async () => {
  expect(await run(quiet(0, 60_000))).toEqual([])
  const chunker = makeChunker()
  for (const f of quiet(0, 60_000)) chunker.push(f)
  expect(chunker.flush()).toEqual([])
})

test("a click shorter than the minimum speech is dropped, not transcribed", async () => {
  expect(await run([...quiet(0, 1000), ...speak(1000, 100), ...quiet(1100, 1000)])).toEqual([])
})
