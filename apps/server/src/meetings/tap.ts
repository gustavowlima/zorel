// Runs in Meet's page. Track discovery starts before Meet creates its peer connections.
// Audio is collected only while the driver can verify its notice in the chat.
export function installMeetingTap() {
  const capacity = 250
  type Frame = { samples: number[]; atMs: number; speaker: string | null }
  const frames: Frame[] = []
  const players = new Set<HTMLAudioElement>()
  const tracks = new WeakSet<MediaStreamTrack>()
  let context: AudioContext | undefined
  let input: GainNode | undefined
  let enabled = false
  let startedAt: number | undefined
  let droppedFrom: number | undefined
  let droppedTo: number | undefined

  const attach = (track: MediaStreamTrack) => {
    if (!input || !context || track.readyState !== "live" || tracks.has(track) || track.kind !== "audio") return // a muted track is attached too: it is silent until its first packet, and its unmute event may never come
    tracks.add(track)
    const stream = new MediaStream([track])
    const source = context.createMediaStreamSource(stream)
    source.connect(input)
    // Chromium can receive RTP without pulling samples from the remote track until playout starts.
    // Audible playout (the browser starts with --mute-audio, so nothing is heard): a muted element that is not in the page
    // leaves the receiver's jitter buffer unpulled, and the track stays silent (what the open-source Vexa bot does too).
    const player = new Audio()
    player.volume = 1
    player.style.cssText = "position:absolute;left:-9999px;width:1px;height:1px"
    player.srcObject = stream
    ;(document.body ?? document.documentElement).appendChild(player)
    players.add(player)
    if (enabled) void player.play().catch(() => undefined)
    track.addEventListener("ended", () => {
      source.disconnect()
      player.pause()
      player.srcObject = null
      players.delete(player)
    }, { once: true })
  }
  const remote = new Set<MediaStreamTrack>()
  const peers = new Set<RTCPeerConnection>()
  const Peer = window.RTCPeerConnection
  window.RTCPeerConnection = class extends Peer {
    constructor(config?: RTCConfiguration) {
      super(config)
      peers.add(this)
      this.addEventListener("track", ({ track }: RTCTrackEvent) => {
        if (track.kind === "video") {
          track.enabled = false
          return
        }
        remote.add(track)
        // A newly negotiated WebRTC track is silent until its first RTP frame.
        track.addEventListener("unmute", () => attach(track))
        track.addEventListener("ended", () => remote.delete(track), { once: true })
        attach(track)
      })
    }
  }

  // Meet may decode the call itself and play it through its own AudioContext: whatever a context that is not ours sends to its destination
  // is mirrored into one track of ours (Meet decodes the call itself: its tracks never reach Chrome's decoder).
  const meetOut = new Map<BaseAudioContext, MediaStreamAudioDestinationNode>()
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    const result = connect.apply(this, args)
    const [destination, output] = args
    if (destination instanceof AudioDestinationNode && this.context !== context && this.context instanceof AudioContext) {
      let out = meetOut.get(this.context)
      if (!out) {
        out = this.context.createMediaStreamDestination()
        meetOut.set(this.context, out)
        const track = out.stream.getAudioTracks()[0]
        if (track) { remote.add(track); attach(track) }
      }
      connect.call(this, out, output ?? 0)
    }
    return result
  } as typeof AudioNode.prototype.connect

  // The 'track' event is not the only way a receiver exists: Meet's own transceivers can be live without one. Every audio receiver of every call is attached.
  const sweep = () => {
    for (const pc of peers) for (const r of pc.getReceivers()) if (r.track.kind === "audio") { remote.add(r.track); attach(r.track) }
    // What the page itself plays: the streams of its own audio and video elements (Meet's participants), whatever way they came.
    for (const el of document.querySelectorAll("audio, video")) {
      const stream = (el as HTMLMediaElement).srcObject
      if (stream instanceof MediaStream) for (const track of stream.getAudioTracks()) { remote.add(track); attach(track) }
    }
  }
  // Who is talking, from Meet's own tiles (a person's tile carries `data-participant-id` and their name). The bot's tile is skipped.
  // Alone with one other person, they are the only one who can be talking; with several, the tile Meet draws as speaking (known glow
  // classes: Meet's class names are obfuscated, so a name is only given when exactly one tile is lit, and none otherwise).
  let speaker: string | null = null
  const LIT = ["Oaajhc", "HX2H7", "wEsLMd", "OgVli", "speaking", "active-speaker"]
  const speakerNow = (): string | null => {
    const others: { name: string; lit: boolean }[] = []
    for (const tile of document.querySelectorAll<HTMLElement>("[data-participant-id]")) {
      if (tile.hasAttribute("data-self-name") || tile.querySelector("[data-self-name]")) continue
      const name = tile.querySelector<HTMLElement>("span.notranslate")?.textContent?.trim()
      if (!name || name.length < 2 || name.length > 50 || /^Google Participant \(|spaces\/|devices\//.test(name)) continue
      if (!others.some((o) => o.name === name)) others.push({ name, lit: LIT.some((cls) => tile.classList.contains(cls) || tile.querySelector("." + CSS.escape(cls)) !== null) })
    }
    if (others.length === 1) return others[0]!.name
    const lit = others.filter((o) => o.lit)
    return lit.length === 1 ? lit[0]!.name : null
  }
  setInterval(() => { if (enabled) speaker = speakerNow() }, 250)
  const setEnabled = async (value: boolean) => {
    enabled = value
    if (!value) {
      for (const player of players) player.pause()
      frames.length = 0
      droppedFrom = undefined
      droppedTo = undefined
      return
    }
    startedAt ??= performance.now()
    if (!context) {
      const options: AudioContextOptions & { sinkId: { type: "none" } } = { sampleRate: 16_000, sinkId: { type: "none" } }
      context = new AudioContext(options)
      if (context.sampleRate !== 16_000) throw Error("Unexpected PCM sampling rate")
      input = context.createGain()
      const processor = context.createScriptProcessor(1024, 1, 1)
      const muted = context.createGain()
      muted.gain.value = 0
      input.connect(processor)
      processor.connect(muted)
      muted.connect(context.destination)
      processor.onaudioprocess = (event) => {
        if (!enabled) return
        const data = event.inputBuffer.getChannelData(0)
        const atMs = Math.max(0, Math.round(performance.now() - startedAt! - 64))
        if (frames.length >= capacity) {
          const dropped = frames.shift()!
          droppedFrom ??= dropped.atMs
          droppedTo = dropped.atMs + 64
        }
        frames.push({ samples: Array.from(data), atMs, speaker })
      }
      for (const track of remote) attach(track)
    }
    sweep()
    for (const player of players) void player.play().catch(() => undefined)
    if (context.state !== "running") await context.resume()
  }

  Object.defineProperty(window, "__zorelMeetingTap", {
    value: {
      setEnabled,
      drain: async () => {
        if (enabled) sweep()
        const batch = { frames: frames.splice(0), droppedFrom, droppedTo, mirrored: meetOut.size }
        droppedFrom = undefined
        droppedTo = undefined
        return batch
      }
    }
  })
}

export interface TapBatch { frames: { samples: number[]; atMs: number; speaker?: string | null }[]; droppedFrom?: number; droppedTo?: number; /** How many of the page's own audio contexts are mirrored: 0 while Meet's sound comes by another way. */ mirrored?: number }

declare global {
  interface Window {
    readonly __zorelMeetingTap?: {
      readonly setEnabled: (enabled: boolean) => Promise<void>
      readonly drain: () => Promise<TapBatch>
    }
  }
}
