// Spec 049, M16 and T105: `AudioSource` is a port, so the transcriber, the notes and the stores never know what feeds
// them (V1: the bot's in-page tap; tests: `fixtureSource`; later: browser pieces). PCM is 16 kHz, mono, float in [-1, 1].
// Audio is never written to disk (M3): a frame lives in memory until the chunk it joined has been transcribed.
import { Data, Stream } from "effect"

export const SAMPLE_RATE = 16_000

export class AudioLost extends Data.TaggedError("AudioLost")<{ readonly reason: string }> {}

// A short piece of audio (20 to 100 ms). `atMs` is its start, in ms from the beginning of the call. `speaker` is the
// page's active-speaker label when it knew one: unverified, one line (cleanName), or null.
export interface PcmFrame {
  readonly samples: Float32Array
  readonly atMs: number
  readonly speaker: string | null
}

export interface AudioSource {
  readonly frames: Stream.Stream<PcmFrame, AudioLost>
}

export const durationMs = (samples: Float32Array | number): number => ((typeof samples === "number" ? samples : samples.length) / SAMPLE_RATE) * 1000

// ---------- the chunker: cuts audio at quiet stretches, never at fixed seconds (S2) ----------

export interface Chunk {
  readonly startMs: number
  readonly endMs: number
  readonly speaker: string | null
  readonly samples: Float32Array
  readonly hardCut: boolean // cut at the maximum for lack of a quiet stretch: the next chunk repeats `overlapMs` of this one's tail
}

export interface ChunkerConfig {
  readonly minMs: number // a quiet stretch ends a chunk once it is this long (target 6 to 12 s)
  readonly softMs: number // past this a shorter quiet stretch is enough
  readonly maxMs: number // never longer than this (20 s)
  readonly quietMs: number // a stretch this long counts as a pause
  readonly softQuietMs: number
  readonly overlapMs: number // kept on a hard cut; the text of the overlap is removed after transcription
  readonly minSpeechMs: number // a chunk with less speech than this is dropped, not transcribed
  readonly rms: number // a frame below this energy is quiet
}

export const CHUNKER: ChunkerConfig = { minMs: 6_000, softMs: 12_000, maxMs: 20_000, quietMs: 400, softQuietMs: 150, overlapMs: 400, minSpeechMs: 300, rms: 0.01 }

const rmsOf = (samples: Float32Array) => {
  let sum = 0
  for (const s of samples) sum += s * s
  return Math.sqrt(sum / Math.max(1, samples.length))
}

export const joined = (pieces: ReadonlyArray<Float32Array>): Float32Array => {
  const out = new Float32Array(pieces.reduce((n, piece) => n + piece.length, 0))
  let at = 0
  for (const piece of pieces) {
    out.set(piece, at)
    at += piece.length
  }
  return out
}

interface Held {
  readonly frame: PcmFrame
  readonly quiet: boolean
}

export interface Chunker {
  readonly push: (frame: PcmFrame) => ReadonlyArray<Chunk>
  readonly flush: () => ReadonlyArray<Chunk>
}

export const makeChunker = (config: ChunkerConfig = CHUNKER): Chunker => {
  let held: Held[] = []
  let speaker: string | null = null

  const span = (frames: ReadonlyArray<Held>) => (frames.length === 0 ? 0 : frames.at(-1)!.frame.atMs + durationMs(frames.at(-1)!.frame.samples) - frames[0]!.frame.atMs)
  const speech = (frames: ReadonlyArray<Held>) => frames.reduce((ms, h) => (h.quiet ? ms : ms + durationMs(h.frame.samples)), 0)
  // Quiet frames at the end of `frames`, in ms.
  const trailingQuiet = (frames: ReadonlyArray<Held>) => {
    let ms = 0
    for (let i = frames.length - 1; i >= 0 && frames[i]!.quiet; i--) ms += durationMs(frames[i]!.frame.samples)
    return ms
  }
  // The last pause of at least `minMs` that has speech before it: where its middle falls, as a frame count; -1 if none.
  const lastPause = (frames: ReadonlyArray<Held>, minMs: number) => {
    let i = frames.length - 1
    while (i >= 0) {
      if (!frames[i]!.quiet) {
        i--
        continue
      }
      const end = i
      while (i >= 0 && frames[i]!.quiet) i--
      const start = i + 1
      const ms = frames.slice(start, end + 1).reduce((n, h) => n + durationMs(h.frame.samples), 0)
      if (start > 0 && ms >= minMs) return Math.floor((start + end + 1) / 2)
    }
    return -1
  }

  const emit = (frames: ReadonlyArray<Held>, hardCut: boolean): Chunk[] => {
    // Leading quiet is trimmed; a piece with too little speech is dropped.
    let from = 0
    while (from < frames.length && frames[from]!.quiet) from++
    const body = frames.slice(Math.max(0, from - 1))
    if (speech(body) < config.minSpeechMs) return []
    return [{ startMs: body[0]!.frame.atMs, endMs: body[0]!.frame.atMs + span(body), speaker, samples: joined(body.map((h) => h.frame.samples)), hardCut }]
  }

  const cut = (at: number, hardCut: boolean): Chunk[] => {
    const out = emit(held.slice(0, at), hardCut)
    let rest = held.slice(at)
    if (hardCut) {
      // Repeat a little of the tail so a word cut in two is heard whole by the next chunk.
      let keep = 0
      let ms = 0
      while (keep < at && ms < config.overlapMs) ms += durationMs(held[at - 1 - keep++]!.frame.samples)
      rest = [...held.slice(at - keep, at), ...rest]
    }
    held = rest
    return out
  }

  const push = (frame: PcmFrame): Chunk[] => {
    const out: Chunk[] = []
    // A new speaker ends the chunk of the last one, once that one has said something.
    if (held.length > 0 && frame.speaker !== null && speaker !== null && frame.speaker !== speaker && speech(held) >= config.minSpeechMs) out.push(...cut(held.length, false))
    if (frame.speaker !== null) speaker = frame.speaker
    held.push({ frame, quiet: rmsOf(frame.samples) < config.rms })
    // Nothing said yet: keep only a breath of leading quiet instead of growing.
    if (speech(held) === 0 && span(held) > config.quietMs) held = held.slice(-Math.ceil(held.length / 4) - 1)
    const length = span(held)
    const quiet = trailingQuiet(held)
    if (length >= config.minMs && quiet >= (length >= config.softMs ? config.softQuietMs : config.quietMs)) out.push(...cut(held.length, false))
    else if (length >= config.maxMs) {
      const pause = lastPause(held, config.softQuietMs)
      out.push(...(pause > 0 ? cut(pause, false) : cut(held.length, true)))
    }
    return out
  }

  const flush = (): Chunk[] => {
    const out = emit(held, false)
    held = []
    return out
  }

  return { push, flush }
}

// The frames of an `AudioSource` as chunks (one chunker per run of the stream), the tail flushed when the call ends.
export const chunked = (source: AudioSource, config: ChunkerConfig = CHUNKER): Stream.Stream<Chunk, AudioLost> =>
  Stream.suspend(() => {
    const chunker = makeChunker(config)
    return source.frames.pipe(
      Stream.flatMap((frame) => Stream.fromIterable(chunker.push(frame))),
      Stream.concat(Stream.suspend(() => Stream.fromIterable(chunker.flush())))
    )
  })

// ---------- a source for tests ----------

export const FRAME_MS = 20
// `ms` of a 220 Hz tone at `level` (speech stand-in), or of silence when level is 0, as 20 ms frames from `atMs`.
export const fixtureFrames = (atMs: number, ms: number, level: number, speaker: string | null = null): PcmFrame[] => {
  const per = (SAMPLE_RATE * FRAME_MS) / 1000
  return Array.from({ length: Math.round(ms / FRAME_MS) }, (_, i) => {
    const samples = new Float32Array(per)
    for (let n = 0; n < per; n++) samples[n] = level * Math.sin((2 * Math.PI * 220 * (i * per + n)) / SAMPLE_RATE)
    return { samples, atMs: atMs + i * FRAME_MS, speaker }
  })
}

export const fixtureSource = (frames: ReadonlyArray<PcmFrame>): AudioSource => ({ frames: Stream.fromIterable(frames) })
