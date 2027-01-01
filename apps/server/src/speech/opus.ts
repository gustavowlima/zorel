// A voice message's file (Opus in Ogg: RFC 3533 and 7845) → the samples a speech model takes. Anyone can have made the file, so
// nothing in it is believed: what doesn't read as one throws, and it is opened a packet at a time, never past `maxMs`.
import * as opus from "opus-decoder"
import { durationMs, joined, SAMPLE_RATE } from "./audio"

const PAGE = 27 // bytes before a page's list of sizes
// Both are read, though one is used: Bun's bundler would drop the other, which the package still names, and the compiled server
// would fail as it starts.
const { OpusDecoder: Decoder } = { ...opus }
const TURN = 250 // packets (5 s of a voice message) before others get the thread

// shortcut: one stream per file, as WhatsApp makes them; read the serial numbers if a file ever mixes two
function* packetsOf(file: Buffer): Generator<Buffer> {
  let begun: Buffer[] = []
  for (let at = 0; at < file.length; ) {
    if (file.toString("latin1", at, at + 4) !== "OggS" || at + PAGE > file.length) throw new Error("not an Ogg file")
    const sizes = file.subarray(at + PAGE, at + PAGE + file[at + PAGE - 1]!)
    at += PAGE + sizes.length
    for (const size of sizes) {
      begun.push(file.subarray(at, at + size))
      at += size
      if (size === 255) continue // it goes on
      yield begun.length === 1 ? begun[0]! : Buffer.concat(begun)
      begun = []
    }
  }
}

export async function samplesOfOpus(file: Buffer, maxMs: number): Promise<Float32Array> {
  const packets = packetsOf(file)
  const head: Buffer | undefined = packets.next().value
  if (head?.toString("latin1", 0, 8) !== "OpusHead" || head.length < 19 || head[9]! > 2) throw new Error("not an Opus recording")
  packets.next() // its title and such
  // One channel out: the decoder mixes two into it.
  const decoder = new Decoder({ sampleRate: SAMPLE_RATE, channels: 1, preSkip: head.readUInt16LE(10) })
  await decoder.ready
  try {
    const pieces: Float32Array[] = []
    let [ms, n] = [0, 0]
    for (const packet of packets) {
      const { channelData, errors } = decoder.decodeFrame(packet)
      if (errors.length) throw new Error("a broken recording")
      pieces.push(channelData[0]!)
      ms += durationMs(channelData[0]!)
      if (ms > maxMs) throw new Error("too long a recording")
      if (++n % TURN === 0) await Bun.sleep(0)
    }
    return joined(pieces)
  } finally {
    decoder.free()
  }
}
