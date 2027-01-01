// A recording becomes text (a dictation in the message box, a WhatsApp voice message) with a speech model of the meetings
// (spec 049), always on this machine. The audio is kept in memory only, like a meeting's.
import { Context, Effect, Semaphore } from "effect"
import { join } from "node:path"
import type { Repository } from "#server/db"
import { CHUNKER, durationMs, makeChunker, SAMPLE_RATE } from "./audio"
import { chosenSpeechModel, DEFAULT_SPEECH_MODEL, type LocalSpeechModelId, type SpeechFailed, speechModelDirectory, type SpeechModelId, speechModelStatus } from "./model"
import { sharedTranscriber, type Transcribe } from "./transcriber"

/** The models that run here (the cloud one never hears a recording), the one chosen for meetings first. */
export const localSpeechModels = (root: string, chosen: SpeechModelId) =>
  Effect.map(Effect.promise(() => speechModelStatus(root, false)), (all) => {
    const first = [chosen, DEFAULT_SPEECH_MODEL]
    const rank = (id: string) => (first.indexOf(id as SpeechModelId) + 1 || first.length + 1)
    return all.filter((model) => !model.cloud).sort((a, b) => rank(a.id) - rank(b.id))
  })

/** 16 kHz mono 16-bit little-endian PCM in base64, as the browser sends it. */
export const samplesOf = (audio: string): Float32Array => {
  const bytes = Buffer.from(audio, "base64")
  return Float32Array.from({ length: Math.floor(bytes.length / 2) }, (_, i) => bytes.readInt16LE(i * 2) / 32768)
}

const FRAME = SAMPLE_RATE / 20 // 50 ms
const one = Semaphore.makeUnsafe(1) // each piece uses two cores: one at a time, so a long recording lets the others in between

/** The recording cut at its pauses (a model hears at most 30 s at once), each piece transcribed in order. */
export const transcribeAll = (samples: Float32Array, transcribe: Transcribe) => {
  const chunker = makeChunker({ ...CHUNKER, overlapMs: 0 })
  const chunks = []
  for (let at = 0; at < samples.length; at += FRAME) chunks.push(...chunker.push({ samples: samples.subarray(at, at + FRAME), atMs: durationMs(at), speaker: null }))
  chunks.push(...chunker.flush())
  return Effect.map(Effect.forEach(chunks, (chunk) => one.withPermits(1)(transcribe(chunk.samples))), (texts) => texts.filter(Boolean).join(" "))
}

const heard = (root: string, id: LocalSpeechModelId) => sharedTranscriber(join(root, speechModelDirectory(id)), id)

/** Loads the model while the person still speaks (a few seconds the first time). */
export const warm = (root: string, id: LocalSpeechModelId) => Effect.forkDetach(Effect.ignore(heard(root, id)))

const readyModel = (store: Pick<Repository, "preference">, root: string) =>
  Effect.map(Effect.flatMap(chosenSpeechModel(store), (chosen) => localSpeechModels(root, chosen)), (models) => models.find((model) => model.installed)?.id as LocalSpeechModelId | undefined)

const hear = (root: string, id: LocalSpeechModelId, samples: Float32Array): Effect.Effect<string, SpeechFailed> => Effect.flatMap(heard(root, id), (transcribe) => transcribeAll(samples, transcribe))

/** `ready`: the model that would hear now; undefined: none is installed. Tests put their own. */
export const Speech = Context.Reference<{ readonly ready: typeof readyModel; readonly hear: typeof hear }>("Speech", { defaultValue: () => ({ ready: readyModel, hear }) })
