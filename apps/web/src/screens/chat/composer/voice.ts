// The microphone, recorded and turned into what the server's speech models hear: 16 kHz mono 16-bit PCM.
const RATE = 16_000

/** Why there is no recording. `insecure`: a page that is not HTTPS has no microphone at all. */
export type NoVoice = "insecure" | "denied" | "missing" | "failed"

export const noVoice = (error: unknown): NoVoice => {
  if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") return globalThis.isSecureContext === false ? "insecure" : "missing"
  const name = (error as Error | undefined)?.name
  return name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" ? "missing" : "failed"
}

export interface Recording {
  /** How loud it is now, 0 to 1. */
  level(): number
  /** Ends it: the audio in base64. */
  stop(): Promise<string>
  cancel(): void
}

export async function startRecording(): Promise<Recording> {
  if (typeof MediaRecorder === "undefined") throw new Error("no recorder")
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const context = new AudioContext()
  const meter = context.createAnalyser()
  context.createMediaStreamSource(stream).connect(meter)
  const frame = new Float32Array(meter.fftSize)
  const recorder = new MediaRecorder(stream)
  const parts: Blob[] = []
  const ended = new Promise<void>((resolve) => { recorder.onstop = () => resolve() })
  recorder.ondataavailable = (event) => void parts.push(event.data)
  recorder.start()
  const close = () => {
    if (recorder.state !== "inactive") recorder.stop()
    for (const track of stream.getTracks()) track.stop()
    void context.close()
  }
  return {
    level() {
      meter.getFloatTimeDomainData(frame)
      return Math.min(1, Math.sqrt(frame.reduce((sum, x) => sum + x * x, 0) / frame.length) * 5) // speech sits near 0.1
    },
    async stop() {
      close()
      await ended
      const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await new Blob(parts, { type: recorder.mimeType }).arrayBuffer()) // decoding resamples
      return pcm(audio.getChannelData(0))
    },
    cancel: close
  }
}

/** Little-endian 16-bit samples in base64. */
export function pcm(samples: Float32Array): string {
  const view = new DataView(new ArrayBuffer(samples.length * 2))
  samples.forEach((x, i) => { view.setInt16(i * 2, Math.max(-1, Math.min(1, x)) * 32767, true) })
  const bytes = new Uint8Array(view.buffer)
  let binary = ""
  for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return btoa(binary)
}
