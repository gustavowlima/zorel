import { beforeEach, expect, test } from "bun:test"
import { audioModelsOf, forgetOpenRouterModels, openRouterAudioModels, RECOMMENDED_AUDIO_MODEL } from "./openrouter-models"

const catalog = [
  { id: "vendor/hears-b", name: "B hears", architecture: { input_modalities: ["text", "audio"], output_modalities: ["text"] }, pricing: { audio: "0.0000015" } },
  { id: "vendor/music", name: "Music", architecture: { input_modalities: ["audio"], output_modalities: ["audio"] }, pricing: {} },
  { id: "vendor/text", name: "Text only", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: {} },
  { id: "vendor/hears-a", name: "A hears", architecture: { input_modalities: ["audio"], output_modalities: ["text"] }, pricing: { audio: "0" } },
  { id: "vendor/hears-c:batch", name: "C batch", architecture: { input_modalities: ["audio"], output_modalities: ["text"] }, pricing: { audio: "0.0000003" } },
  { id: "openrouter/auto", name: "Auto Router", architecture: { input_modalities: ["audio"], output_modalities: ["text"] }, pricing: { prompt: "-1" } },
  { id: RECOMMENDED_AUDIO_MODEL, name: "Z recommended", architecture: { input_modalities: ["audio"], output_modalities: ["text"] }, pricing: { audio: "0.0000003" } }
]

beforeEach(forgetOpenRouterModels)

test("only models that take audio in and give text back are listed: no routers or batch variants, the recommended first, then by name", () => {
  expect(audioModelsOf(catalog)).toEqual([
    { id: RECOMMENDED_AUDIO_MODEL, name: "Z recommended", audioPrice: 0.3, recommended: true },
    { id: "vendor/hears-a", name: "A hears", audioPrice: null },
    { id: "vendor/hears-b", name: "B hears", audioPrice: 1.5 }
  ])
})

test("the catalog is kept for an hour and the last copy serves when a read fails", async () => {
  let calls = 0
  const ok = (async () => { calls++; return Response.json({ data: catalog }) }) as unknown as typeof fetch
  const down = (async () => new Response("no", { status: 503 })) as unknown as typeof fetch
  const t0 = 1_000_000
  expect((await openRouterAudioModels(ok, t0)).length).toBe(3)
  await openRouterAudioModels(ok, t0 + 59 * 60_000)
  expect(calls).toBe(1)
  expect((await openRouterAudioModels(down, t0 + 61 * 60_000)).length).toBe(3)
  forgetOpenRouterModels()
  await expect(openRouterAudioModels(down, t0)).rejects.toThrow()
})
