// A voice message: play it, and read it. The sound comes from WhatsApp when it is first played; the words, folded under it, come
// from the speech model dictation uses, on Zorel's computer.
import type { WhatsAppMessage } from "@zorel/client"
import { ChevronDown, Pause, Play } from "@zorel/icons"
import { formatNumber } from "@zorel/i18n"
import { Button, Collapse, Spinner, cx } from "@zorel/ui"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { SpeechModelMenu, useSpeechModel } from "../chat/composer/speech-model"
import { m } from "./messages"

const BARS = 48
/** The sender's wave in BARS heights, in percent; a low line when WhatsApp sent none. */
const barsOf = (wave: readonly number[]) => Array.from({ length: BARS }, (_, i) => Math.max(10, wave[Math.floor((i * wave.length) / BARS)] ?? 0))
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`

let playing: HTMLAudioElement | undefined // one at a time, in the whole app
const SPEEDS = [1, 1.5, 2]
let chosen = 1 // for the next ones too, until the app is opened again

function usePlayer(load: () => Promise<ArrayBuffer | number[]>, seconds: number) {
  const [state, setState] = useState<"idle" | "loading" | "playing" | "failed">("idle")
  const [at, setAt] = useState(0)
  const [speed, setSpeed] = useState(chosen)
  const audio = useRef<HTMLAudioElement>(undefined)
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      audio.current?.pause()
      if (audio.current?.src) URL.revokeObjectURL(audio.current.src)
      audio.current = undefined
    }
  }, [])
  // Each frame, not on `timeupdate`, which comes four times a second.
  useEffect(() => {
    if (state !== "playing") return
    let frame = requestAnimationFrame(function next() {
      setAt(audio.current?.currentTime ?? 0)
      frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
  }, [state])

  const toggle = async () => {
    if (state === "playing") return audio.current?.pause()
    if (!audio.current) {
      audio.current = new Audio()
      audio.current.onplay = () => setState("playing")
      audio.current.onpause = () => setState("idle")
      audio.current.onended = () => setAt(0)
    }
    const el = audio.current
    if (playing !== el) playing?.pause()
    playing = el
    try {
      if (!el.src) {
        el.load() // Safari lets it play after the wait only if the press itself touched it
        setState("loading")
        const bytes = new Uint8Array(await load())
        if (gone.current) return
        if (playing !== el) return setState("idle") // another was pressed meanwhile
        el.src = URL.createObjectURL(new Blob([bytes], { type: bytes[0] === 0x52 ? "audio/wav" : "" })) // R of RIFF; else the browser finds out
      }
      setSpeed(chosen)
      el.playbackRate = chosen
      await el.play()
    } catch {
      if (!gone.current) setState("failed")
    }
  }
  const seek = (to: number) => {
    if (audio.current?.src) audio.current.currentTime = to
    setAt(to)
  }
  const faster = () => {
    chosen = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!
    setSpeed(chosen)
    if (audio.current) audio.current.playbackRate = chosen
  }
  // What the sender says it lasts may be missing or wrong: once the sound is here, its own length counts.
  const real = audio.current?.duration
  return { state, at, toggle, seek, speed, faster, ready: !!audio.current?.src, length: real && Number.isFinite(real) ? real : Math.max(seconds, 1) }
}

/** `end`: what goes under the wave's far end, as the time it was sent. */
function Player({ audio, load, end }: { audio: NonNullable<WhatsAppMessage["audio"]>; load: () => Promise<ArrayBuffer | number[]>; end: ReactNode }) {
  const { state, at, toggle, seek, speed, faster, ready, length } = usePlayer(load, audio.seconds)
  const on = state === "playing"
  const loading = state === "loading"
  const Icon = on ? Pause : Play
  const times = `${formatNumber(speed)}×`
  return (
    <div className="flex items-center gap-3">
      <Button aria-label={m(on ? "pause" : "play")} isPending={loading} className="w-(--control-h) flex-none rounded-full p-0" onPress={() => void toggle()}>
        {loading ? <Spinner label={m("loadingVoice")} /> : <Icon size={20} aria-hidden />}
      </Button>
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
        <div className="relative flex h-6 items-center justify-between">
          {/* biome-ignore lint/suspicious/noArrayIndexKey: bars in fixed places. */}
          {barsOf(audio.wave).map((height, i) => <span key={i} aria-hidden className={cx("w-0.5 rounded-full", i / BARS < at / length ? "bg-fg" : "bg-fg-dim/50")} style={{ height: `${height}%` }} />)}
          <input type="range" min={0} max={length} step={0.1} value={Math.min(at, length)} disabled={!ready} onChange={(e) => seek(Number(e.target.value))}
            aria-label={m("position")} aria-valuetext={clock(at)} className="absolute inset-0 m-0 w-full cursor-pointer opacity-0 disabled:cursor-default" />
        </div>
        <div className="flex items-center justify-between gap-3 text-label leading-label text-fg-dim tabular-nums">
          {state === "failed" ? <span className="text-fg-muted">{m("notPlayed")}</span> : (
            <span className="flex items-center gap-2">
              {clock(at || (ready ? length : audio.seconds))}
              {(on || at > 0) && (
                <Button aria-label={m("speed", { times })} className="relative h-4 rounded-full px-1.5 text-label leading-none touch:after:absolute touch:after:-inset-x-3 touch:after:-inset-y-2" onPress={faster}>{times}</Button>
              )}
            </span>
          )}
          {end}
        </div>
      </div>
    </div>
  )
}

const QUIET = "h-auto! p-0! text-fg-muted data-[hovered]:text-fg touch:min-h-8!"

/** The words, folded to their first line; or the quiet way to have them. */
function Words({ message: x, onHear }: { message: WhatsAppMessage; onHear: (id: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const id = useId()
  const model = useSpeechModel({ onNote: setNote, onReady: () => void onHear(x.id).catch(() => setNote(m("notHeard"))) })
  if (x.text) {
    return (
      <div>
        <button type="button" aria-expanded={open} aria-controls={id} aria-label={m("words")} onClick={() => setOpen((was) => !was)}
          className="flex w-full cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-small text-fg-muted hover:text-fg touch:min-h-8">
          <span className="min-w-0 flex-1 truncate">{open ? m("words") : x.text}</span>
          <ChevronDown size={14} aria-hidden className={cx("flex-none transition-transform duration-(--dur-fast) motion-reduce:transition-none", open && "rotate-180")} />
        </button>
        <Collapse open={open} id={id}><p className="m-0 pt-1 text-body leading-body whitespace-pre-wrap text-fg select-text wrap-anywhere">{x.text}</p></Collapse>
      </div>
    )
  }
  if (x.hearing === "now") return <span role="status" className="flex items-center gap-2 text-small text-fg-muted"><Spinner label={m("hearing")} />{m("hearing")}</span>
  const label = model.percent ?? m(x.hearing === "failed" ? "hearAgain" : "hear")
  return (
    <span className="flex flex-wrap items-center gap-x-2 text-small text-fg-muted touch:min-h-8">
      {note ?? (x.hearing === "failed" && m("notHeard"))}
      {model.ready
        ? <Button variant="link" className={QUIET} onPress={() => void model.press()}>{label}</Button>
        : <SpeechModelMenu model={model} offer={m("hearOffer")} trigger={<Button variant="link" className={cx(QUIET, "tabular-nums")}>{label}</Button>} />}
    </span>
  )
}

export function VoiceMessage({ conversationId, message: x, audio, end, onHear }: { conversationId: string; message: WhatsAppMessage; audio: NonNullable<WhatsAppMessage["audio"]>; end: ReactNode; onHear: (id: string) => Promise<unknown> }) {
  return (
    <div className="flex w-75 max-w-full flex-col gap-1.5">
      <Player audio={audio} load={() => platform.call("engine_download", { path: engine.whatsapp.audioPath(conversationId, x.id) })} end={end} />
      <Words message={x} onHear={onHear} />
    </div>
  )
}
