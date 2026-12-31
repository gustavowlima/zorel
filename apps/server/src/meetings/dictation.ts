// Dictation in the message box: a short recording becomes text with a speech model of the meetings (spec 049), always on
// this machine. The audio is kept in memory only, like a meeting's.
import { Effect, Semaphore } from "effect"
import { join } from "node:path"
import { CHUNKER, durationMs, makeChunker, SAMPLE_RATE } from "./audio"
import { DEFAULT_SPEECH_MODEL, type LocalSpeechModelId, speechModelDirectory, type SpeechModelId, speechModelStatus } from "./model"
import { sharedTranscriber, type Transcribe } from "./transcriber"

/** The models that run here (the cloud one never hears a dictation), the one chosen for meetings first. */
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

/** The recording cut at its pauses (a model hears at most 30 s at once), each piece transcribed in order. */
export const transcribeAll = (samples: Float32Array, transcribe: Transcribe) => {
  const chunker = makeChunker({ ...CHUNKER, overlapMs: 0 })
  const chunks = []
  for (let at = 0; at < samples.length; at += FRAME) chunks.push(...chunker.push({ samples: samples.subarray(at, at + FRAME), atMs: durationMs(at), speaker: null }))
  chunks.push(...chunker.flush())
  return Effect.map(Effect.forEach(chunks, (chunk) => transcribe(chunk.samples)), (texts) => texts.filter(Boolean).join(" "))
}

const heard = (root: string, id: LocalSpeechModelId) => sharedTranscriber(join(root, speechModelDirectory(id)), id)

/** Loads the model while the person still speaks (a few seconds the first time). */
export const warm = (root: string, id: LocalSpeechModelId) => Effect.forkDetach(Effect.ignore(heard(root, id)))

const one = Semaphore.makeUnsafe(1) // each uses two cores: one person at a time, the next waits a moment

export const dictate = (root: string, id: LocalSpeechModelId, audio: string) =>
  one.withPermits(1)(Effect.flatMap(heard(root, id), (transcribe) => transcribeAll(samplesOf(audio), transcribe)))
