import { expect, test } from "bun:test"
import { Effect } from "effect"
import { openRouterTranscriber, wavOf } from "./transcriber"

test("a WAV of the samples has a 16 kHz mono 16-bit header and clamps the samples", () => {
  const wav = wavOf(Float32Array.of(0, 1, -1, 2))
  const view = new DataView(wav.buffer)
  expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF")
  expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE")
  expect(view.getUint32(24, true)).toBe(16_000)
  expect(view.getUint16(22, true)).toBe(1)
  expect(view.getUint16(34, true)).toBe(16)
  expect(view.getUint32(40, true)).toBe(8)
  expect([1, 2, 3].map((i) => view.getInt16(44 + i * 2, true))).toEqual([32767, -32767, 32767])
})

test("OpenRouter transcription sends the chunk as WAV with the key and returns the trimmed text", async () => {
  type Part = { type: string; input_audio?: { data: string; format: string } }
  let request: { url: string; headers: Headers; body: { model: string; messages: { content: Part[] }[] } } | undefined
  const fetcher = (async (url: string, init: RequestInit) => {
    request = { url, headers: new Headers(init.headers), body: JSON.parse(init.body as string) }
    return Response.json({ choices: [{ message: { content: "  olá, pessoal  " } }] })
  }) as unknown as typeof fetch
  const text = await Effect.runPromise(openRouterTranscriber("sk-test", "vendor/audio-model", fetcher)(Float32Array.of(0.1, 0.2)))
  expect(text).toBe("olá, pessoal")
  expect(request?.url).toBe("https://openrouter.ai/api/v1/chat/completions")
  expect(request?.headers.get("authorization")).toBe("Bearer sk-test")
  expect(request?.body.model).toBe("vendor/audio-model")
  const audio = request?.body.messages[0]?.content.find((part) => part.type === "input_audio")?.input_audio
  expect(audio?.format).toBe("wav")
  expect(Buffer.from(audio?.data ?? "", "base64").subarray(0, 4).toString()).toBe("RIFF")
})

test("an OpenRouter failure becomes a failed call, never a made-up transcript", async () => {
  const fetcher = (async () => new Response("no", { status: 402 })) as unknown as typeof fetch
  const result = await Effect.runPromise(Effect.flip(openRouterTranscriber("sk-test", "vendor/audio-model", fetcher)(Float32Array.of(0))))
  expect(result.reason).toBe("media_unreachable")
})
