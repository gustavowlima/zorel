import { createHash } from "node:crypto"
import { access, mkdir, mkdtemp, rename, rm } from "node:fs/promises"
import { join } from "node:path"
import { MEETING_SPEECH_MODELS } from "@zorel/contracts"
import { Data, Effect } from "effect"
import type { Repository } from "#server/db"

/** The names are the ones a meeting shows when its call fails for it. */
export class SpeechFailed extends Data.TaggedError("SpeechFailed")<{ readonly reason: "model_unavailable" | "media_unreachable" }> {}

export type SpeechModelId = (typeof MEETING_SPEECH_MODELS)[number]
// The ones that run on this server: the others have nothing to download.
export type LocalSpeechModelId = Exclude<SpeechModelId, "openrouter">
export type SpeechKind = "transducer" | "whisper"

// Files are pinned by revision, size and SHA-256: a download that differs is rejected.
interface Spec {
  readonly directory: string
  readonly origin: string
  readonly kind: SpeechKind
  readonly sizeMb: number
  readonly files: ReadonlyArray<readonly [name: string, size: number, sha256: string]>
}

const PARAKEET = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
export const SPEECH_MODELS: Record<LocalSpeechModelId, Spec> = {
  // NVIDIA Parakeet TDT 0.6B v3, converted to int8 ONNX by the sherpa-onnx project (CC BY 4.0). Best quality, 25 languages.
  "parakeet-v3": {
    directory: PARAKEET,
    origin: `https://huggingface.co/csukuangfj/${PARAKEET}/resolve/ed5d745623472f97cfc2e6c2916ee248798fc5a8`,
    kind: "transducer",
    sizeMb: 670,
    files: [
      ["encoder.int8.onnx", 652_282_294, "1afbe69c1ffdabee94755f42e4daf1d93549131a3da11356bda84fcef0f2c479"],
      ["decoder.int8.onnx", 11_845_274, "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5"],
      ["joiner.int8.onnx", 6_355_277, "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98"],
      ["tokens.txt", 93_939, "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d"]
    ]
  },
  // OpenAI Whisper large-v3-turbo (multilingual), int8 ONNX by the sherpa-onnx project (MIT). The most accurate Whisper that is still practical on a CPU; slower than Parakeet.
  "whisper-turbo": {
    directory: "sherpa-onnx-whisper-turbo-int8",
    origin: "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-turbo/resolve/2ca6ff69fc878651b770880507669577ac41c2ff",
    kind: "whisper",
    sizeMb: 1_040,
    files: [
      ["turbo-encoder.int8.onnx", 674_716_297, "b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b"],
      ["turbo-decoder.int8.onnx", 361_080_764, "20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547"],
      ["turbo-tokens.txt", 816_730, "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126"]
    ]
  },
  // OpenAI Whisper small (multilingual), int8 ONNX by the sherpa-onnx project (MIT). A middle step between Base and Turbo.
  "whisper-small": {
    directory: "sherpa-onnx-whisper-small-int8",
    origin: "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-small/resolve/8f3c18b358db4d1f2fc1eae49d75cd20989e4309",
    kind: "whisper",
    sizeMb: 375,
    files: [
      ["small-encoder.int8.onnx", 112_442_483, "4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9"],
      ["small-decoder.int8.onnx", 262_226_114, "acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee"],
      ["small-tokens.txt", 816_730, "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126"]
    ]
  },
  // OpenAI Whisper base (multilingual), int8 ONNX by the sherpa-onnx project (MIT). Smaller and faster, less accurate.
  "whisper-base": {
    directory: "sherpa-onnx-whisper-base-int8",
    origin: "https://huggingface.co/csukuangfj/sherpa-onnx-whisper-base/resolve/bb53ee204431c90d314c1cc08d28d23e5b7927cc",
    kind: "whisper",
    sizeMb: 160,
    files: [
      ["base-encoder.int8.onnx", 29_120_534, "0b8fb1304b6109976038efff5ace81720e00386f3ff6b54ee8c75291ca0a1e11"],
      ["base-decoder.int8.onnx", 130_672_026, "9759d217388a01b3a4c7c15533201067b48ae819c4daafc8624e64b9409dc02d"],
      ["base-tokens.txt", 816_730, "b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126"]
    ]
  }
}

export const DEFAULT_SPEECH_MODEL: SpeechModelId = "parakeet-v3"
export const isSpeechModel = (id: string | undefined): id is SpeechModelId => !!id && (MEETING_SPEECH_MODELS as ReadonlyArray<string>).includes(id)


export const MEETING_SPEECH_MODEL = "meetings:speechModel" // a preference, chosen in Settings, Meetings; whatever hears here uses it
export const chosenSpeechModel = (store: Pick<Repository, "preference">) =>
  Effect.map(store.preference(MEETING_SPEECH_MODEL), (saved): SpeechModelId => (isSpeechModel(saved ?? undefined) ? (saved as SpeechModelId) : DEFAULT_SPEECH_MODEL))
/** Where the models are kept, in the data folder: the name from when only meetings used them. */
export const speechModelsRoot = (dataDir: string) => join(dataDir, "meeting-models")

const directoryOf = (root: string, id: LocalSpeechModelId) => join(root, SPEECH_MODELS[id].directory)
const complete = (directory: string, id: LocalSpeechModelId) =>
  Promise.all(SPEECH_MODELS[id].files.map(([file]) => access(join(directory, file)))).then(() => true, () => false)

// In-memory state of the downloads running on this server: shared by the call that needs a model and the settings button.
const running = new Map<LocalSpeechModelId, Promise<string>>()
const progress = new Map<LocalSpeechModelId, number>()
const failed = new Set<LocalSpeechModelId>()

async function download(id: LocalSpeechModelId, directory: string, signal: AbortSignal) {
  const { files, origin } = SPEECH_MODELS[id]
  const total = files.reduce((n, [, size]) => n + size, 0)
  let done = 0
  for (const [file, size, digest] of files) {
    const response = await fetch(`${origin}/${file}`, { signal })
    if (!response.ok || !response.body) throw Error("Speech model download failed")
    const hash = createHash("sha256")
    const writer = Bun.file(join(directory, file)).writer()
    const reader = response.body.getReader()
    let bytes = 0
    try {
      while (true) {
        const { done: finished, value } = await reader.read()
        if (finished) break
        bytes += value.byteLength
        if (bytes > size) throw Error("Unexpected speech model size")
        hash.update(value)
        writer.write(value)
        await writer.flush()
        progress.set(id, (done + bytes) / total)
      }
      if (bytes !== size || hash.digest("hex") !== digest) throw Error("Speech model checksum mismatch")
    } finally {
      await Promise.allSettled([reader.cancel(), writer.end()])
    }
    done += size
  }
}

const install = (root: string, id: LocalSpeechModelId): Promise<string> => {
  const current = running.get(id)
  if (current) return current
  const target = directoryOf(root, id)
  const run = (async () => {
    if (await complete(target, id)) return target
    failed.delete(id)
    progress.set(id, 0)
    await mkdir(root, { recursive: true, mode: 0o700 })
    const staging = await mkdtemp(join(root, "download-"))
    try {
      await download(id, staging, AbortSignal.timeout(30 * 60_000))
      try {
        await rename(staging, target)
      } catch (error) {
        if (!await complete(target, id)) throw error
      }
      return target
    } catch (error) {
      failed.add(id)
      throw error
    } finally {
      await rm(staging, { recursive: true, force: true })
      running.delete(id)
      progress.delete(id)
    }
  })()
  running.set(id, run)
  return run
}

export const prepareMeetingModel = (root: string, id: LocalSpeechModelId) =>
  Effect.tryPromise({ try: () => install(root, id), catch: () => new SpeechFailed({ reason: "model_unavailable" }) })

// Starts the download and returns at once; the settings page reads the progress.
export const startSpeechModelDownload = (root: string, id: SpeechModelId) => {
  if (id !== "openrouter") void install(root, id).catch(() => undefined)
}

export const isDownloading = (id: SpeechModelId) => id !== "openrouter" && running.has(id)

export const removeSpeechModel = (root: string, id: SpeechModelId) => id === "openrouter" ? Promise.resolve() : rm(directoryOf(root, id), { recursive: true, force: true })

export const speechModelStatus = (root: string, openRouterKey: boolean) =>
  Promise.all(MEETING_SPEECH_MODELS.map(async (id) => {
    if (id === "openrouter") return { id, sizeMb: 0, installed: openRouterKey, cloud: true, downloading: false }
    return {
      id,
      sizeMb: SPEECH_MODELS[id].sizeMb,
      installed: await complete(directoryOf(root, id), id),
      downloading: running.has(id),
      ...(running.has(id) && { progress: progress.get(id) ?? 0 }),
      ...(failed.has(id) && !running.has(id) && { failed: true })
    }
  }))

export const speechModelDirectory = (id: LocalSpeechModelId) => SPEECH_MODELS[id].directory
export const speechModelKind = (id: LocalSpeechModelId) => SPEECH_MODELS[id].kind
export const speechModelFiles = (id: LocalSpeechModelId) => SPEECH_MODELS[id].files.map(([file]) => file)
