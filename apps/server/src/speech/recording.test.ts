import { expect, test } from "bun:test"
import { Effect } from "effect"
import { SAMPLE_RATE } from "./audio"
import { localSpeechModels, samplesOf, transcribeAll } from "./recording"

const voice = (seconds: number) => Float32Array.from({ length: seconds * SAMPLE_RATE }, (_, i) => Math.sin(i / 8) * 0.3)

test("the browser's base64 PCM becomes samples, and a loose last byte is left out", () => {
  const bytes = Buffer.alloc(7)
  bytes.writeInt16LE(16384, 0)
  bytes.writeInt16LE(-32768, 2)
  expect([...samplesOf(bytes.toString("base64"))]).toEqual([0.5, -1, 0])
})

test("a long recording is heard in pieces a model takes, in order, and silence says nothing", async () => {
  const heard: number[] = []
  const transcribe = (samples: Float32Array) => Effect.sync(() => { heard.push(samples.length / SAMPLE_RATE); return `part ${heard.length}` })
  const text = await Effect.runPromise(transcribeAll(voice(70), transcribe))
  expect(heard.length).toBeGreaterThan(2)
  expect(Math.max(...heard)).toBeLessThanOrEqual(30)
  expect(heard.reduce((a, b) => a + b, 0)).toBeCloseTo(70, 0)
  expect(text).toBe(heard.map((_, i) => `part ${i + 1}`).join(" "))
  heard.length = 0
  expect(await Effect.runPromise(transcribeAll(new Float32Array(SAMPLE_RATE * 3), transcribe))).toBe("")
  expect(heard).toEqual([])
})

test("only models that run here are offered, the chosen one first", async () => {
  const ids = async (chosen: "whisper-base" | "openrouter") => (await Effect.runPromise(localSpeechModels("/nonexistent", chosen))).map((model) => model.id)
  expect((await ids("whisper-base")).slice(0, 2)).toEqual(["whisper-base", "parakeet-v3"])
  expect(await ids("openrouter")).not.toContain("openrouter")
  expect((await ids("openrouter"))[0]).toBe("parakeet-v3")
})
