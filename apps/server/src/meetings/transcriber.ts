import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { access } from "node:fs/promises"
import { dirname, join } from "node:path"
import { dlopen } from "bun:ffi"
import { Effect } from "effect"
import { SAMPLE_RATE } from "./audio"
import { CallFailed } from "./bot"
import { speechModelFiles, speechModelKind, type LocalSpeechModelId } from "./model"

interface SpeechStream {
  acceptWaveform(audio: { sampleRate: number; samples: Float32Array }): void
  setOption(key: string, value: string): void
}
interface Recognizer {
  createStream(): SpeechStream
  decodeAsync(stream: SpeechStream): Promise<{ text: string }>
}
interface Sherpa {
  OfflineRecognizer: { createAsync(config: object): Promise<Recognizer> }
}

export type Transcribe = (samples: Float32Array) => Effect.Effect<string, CallFailed>

const IDLE_MS = 10 * 60_000 // a model takes 0.5 to 3 GB of memory: one nobody used this long is let go, and the next use loads it again

// Letting go isn't enough: the collector doesn't see how big a native model is, and on Linux the C library keeps what was
// freed (each new load then takes more). Measured: 1.4 GB kept without this, 0.1 GB with it.
const giveBack = async () => {
  for (let i = 0; i < 2; i++) { // what the first pass lets go of is freed only after it
    Bun.gc(true)
    await Bun.sleep(1_000)
  }
  if (process.platform !== "linux") return
  try {
    dlopen("libc.so.6", { malloc_trim: { args: ["usize"], returns: "int" } }).symbols.malloc_trim(0)
  } catch {} // another C library (musl): it has no such call
}

const shared = new Map<string, ReturnType<typeof localTranscriber>>()
/** One recognizer per model for the whole server: a meeting and a dictation use the same one. */
export function sharedTranscriber(directory: string, id: LocalSpeechModelId) {
  const known = shared.get(directory) ?? localTranscriber(directory, id)
  shared.set(directory, known)
  return known
}

// Load once on demand. Packaged servers load the native module from the bundle beside the binary.
export function localTranscriber(directory: string | undefined, id: LocalSpeechModelId) {
  let loaded: Promise<Recognizer> | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  const used = () => {
    clearTimeout(idle)
    idle = setTimeout(() => {
      loaded = undefined
      void giveBack()
    }, IDLE_MS)
    idle.unref?.()
  }
  return Effect.tryPromise({
    try: async () => {
      if (!directory) throw Error("Meeting model directory missing")
      if (!loaded) {
        const filenames = speechModelFiles(id)
        await Promise.all(filenames.map((filename) => access(join(directory, filename))))
        const bundle = join(dirname(process.execPath), "speech")
        const entry = join(bundle, "node_modules", "sherpa-onnx-node", "sherpa-onnx.js")
        const library = "sherpa-onnx-node"
        const { OfflineRecognizer } = (existsSync(entry)
          ? createRequire(join(bundle, "package.json"))(entry)
          : require(library)) as Sherpa
        const file = (suffix: string) => join(directory, filenames.find((name) => name.endsWith(suffix))!)
        const common = { tokens: file("tokens.txt"), numThreads: 2, provider: "cpu" }
        loaded = OfflineRecognizer.createAsync({
          featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
          modelConfig: speechModelKind(id) === "whisper"
            // Whisper detects the spoken language; its 30 s window is longer than the chunker's 20 s limit.
            ? { ...common, whisper: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.int8.onnx"), language: "", task: "transcribe", tailPaddings: -1 } }
            : { ...common, transducer: { encoder: file("encoder.int8.onnx"), decoder: file("decoder.int8.onnx"), joiner: file("joiner.int8.onnx") }, modelType: "nemo_transducer" }
        })
      }
      try {
        used()
        return await loaded
      } catch (error) {
        loaded = undefined
        throw error
      }
    },
    catch: () => new CallFailed({ reason: "model_unavailable" })
  }).pipe(Effect.map((recognizer): Transcribe => (samples) => Effect.tryPromise({
    try: async () => {
      used()
      const stream = recognizer.createStream()
      // Whisper's default cap (6 tokens/s) cuts off ordinary speech, worse in Portuguese; the 224-token context still bounds it.
      if (speechModelKind(id) === "whisper") stream.setOption("max_tokens_per_second", "20")
      stream.acceptWaveform({ samples, sampleRate: SAMPLE_RATE })
      return (await recognizer.decodeAsync(stream)).text.trim()
    },
    catch: (error) => error
  }).pipe(
    // The segment only says it failed; this is the one place the cause is still known.
    Effect.tapError((error) => Effect.logWarning("transcription failed", { model: id, seconds: samples.length / SAMPLE_RATE, error: String(error) })),
    Effect.mapError(() => new CallFailed({ reason: "media_unreachable" }))
  )))
}

// ---------- OpenRouter: the audio of a chunk is sent to an audio-capable model, which returns its text ----------

// 16 kHz mono 16-bit PCM in a WAV container, in memory only.
export function wavOf(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string) => {
    for (const [i, char] of [...value].entries()) view.setUint8(at + i, char.charCodeAt(0))
  }
  text(0, "RIFF"); view.setUint32(4, 36 + samples.length * 2, true); text(8, "WAVE"); text(12, "fmt ")
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, "data"); view.setUint32(40, samples.length * 2, true)
  for (const [i, sample] of samples.entries()) view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true)
  return bytes
}

// The model is always the person's choice: none is assumed.
export const openRouterTranscriber = (key: string, model: string, fetcher: typeof fetch = fetch): Transcribe => (samples) => Effect.tryPromise({
  try: async (signal) => {
    const response = await fetcher("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [{ role: "user", content: [
          { type: "text", text: "Transcribe this audio exactly as spoken, in its original language. Reply with the transcript only. If there is no speech, reply with nothing." },
          { type: "input_audio", input_audio: { data: Buffer.from(wavOf(samples)).toString("base64"), format: "wav" } }
        ] }]
      })
    })
    if (!response.ok) throw Error("OpenRouter transcription failed")
    const body = await response.json() as { choices?: { message?: { content?: string } }[] }
    return (body.choices?.[0]?.message?.content ?? "").trim()
  },
  catch: () => new CallFailed({ reason: "media_unreachable" })
})
