// Speaking instead of typing: the microphone beside Send. What is said becomes text in the box, to read before sending.
// The first time, it offers the speech model to download; the audio is transcribed on Zorel's machine and kept nowhere.
import { t } from "@zorel/i18n"
import { Check, Close, Mic } from "@zorel/icons"
import { Button, IconButton, Menu, Spinner, cx } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { engine } from "../../../engine"
import { m } from "./messages"
import { noVoice, startRecording, type Recording } from "./voice"

type Speech = Awaited<ReturnType<typeof engine.meetings.dictation>>

/** The best and the light one; the others are in Settings, Meetings. */
const OFFERED = ["parakeet-v3", "whisper-base"] as const
const MAX_MS = 5 * 60_000
const TICK_MS = 100
const SILENCE: readonly number[] = Array(16).fill(0)

export interface DictateProps {
  /** The size of the box's own buttons. */
  className: string
  onText: (text: string) => void
  /** What the person should know (no microphone, nothing heard, the model is ready), under the box. */
  onNote: (note: string | null) => void
  /** It has the box's end for itself while it listens and writes: Send waits. */
  onActive: (active: boolean) => void
}

export function Dictate({ className, onText, onNote, onActive }: DictateProps) {
  const [speech, setSpeech] = useState<Speech>()
  const [offering, setOffering] = useState(false)
  const [phase, setPhase] = useState<"idle" | "starting" | "listening" | "writing">("idle")
  const [levels, setLevels] = useState(SILENCE)
  const [started, setStarted] = useState(0)
  const recording = useRef<Recording>(undefined)
  const gone = useRef(false)
  const asking = useRef(false)
  const loading = speech?.models.find((model) => model.downloading)

  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      recording.current?.cancel()
    }
  }, [])

  const go = (next: typeof phase) => {
    setPhase(next)
    onActive(next !== "idle")
  }

  const listen = async () => {
    go("starting")
    try {
      const made = await startRecording()
      if (gone.current) return made.cancel()
      recording.current = made
      setLevels(SILENCE)
      setStarted(Date.now())
      go("listening")
    } catch (error) {
      if (gone.current) return
      onNote(m(`voice.${noVoice(error)}`))
      go("idle")
    }
  }

  const cancel = () => {
    recording.current?.cancel()
    recording.current = undefined
    go("idle")
  }

  const finish = async () => {
    const made = recording.current
    if (!made) return
    recording.current = undefined
    go("writing")
    try {
      const { text } = await engine.meetings.dictate(await made.stop())
      if (gone.current) return
      if (text) onText(text)
      else onNote(m("voice.nothing"))
    } catch {
      if (gone.current) return
      setSpeech(undefined) // the model may be gone: the next press asks again
      onNote(m("voice.failed"))
    }
    if (!gone.current) go("idle")
  }

  // The first press asks the server: with a model it listens, without one it offers the download.
  const press = async () => {
    onNote(null)
    if (speech?.ready) {
      void engine.meetings.dictation().catch(() => undefined) // the server loads the model meanwhile
      return listen()
    }
    if (asking.current) return // a second press before the answer would open a second microphone
    asking.current = true
    try {
      const now = await engine.meetings.dictation()
      if (gone.current) return
      setSpeech(now)
      if (now.ready) return listen()
      if (now.canDownload || now.models.some((model) => model.downloading)) setOffering(true)
      else onNote(m("voice.askAdmin"))
    } catch {
      if (!gone.current) onNote(t("common.loadFailed"))
    } finally {
      asking.current = false
    }
  }

  const download = async (id: (typeof OFFERED)[number]) => {
    try {
      await engine.meetings.downloadSpeechModel(id)
      setSpeech(await engine.meetings.dictation())
    } catch {
      onNote(m("voice.downloadFailed"))
    }
  }

  useEffect(() => {
    if (!loading) return
    const timer = setInterval(() => void engine.meetings.dictation().then((now) => {
      if (gone.current) return
      setSpeech(now)
      if (now.models.some((model) => model.downloading)) return
      setOffering(false)
      onNote(m(now.ready ? "voice.ready" : "voice.downloadFailed"))
    }, () => undefined), 1000)
    return () => clearInterval(timer)
  }, [loading?.id])

  const latest = useRef({ cancel, finish })
  latest.current = { cancel, finish }
  useEffect(() => {
    if (phase !== "listening") return
    const timer = setInterval(() => {
      setLevels((held) => [...held.slice(1), recording.current?.level() ?? 0])
      if (Date.now() - started > MAX_MS) void latest.current.finish()
    }, TICK_MS)
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      latest.current.cancel()
    }
    document.addEventListener("keydown", onKey, true)
    return () => {
      clearInterval(timer)
      document.removeEventListener("keydown", onKey, true)
    }
  }, [phase, started])

  if (phase === "starting" || phase === "writing") {
    return <span className={cx(className, "ml-auto flex items-center justify-center")}><Spinner label={m(phase === "writing" ? "voice.writing" : "voice.starting")} /></span>
  }
  if (phase === "listening") {
    const seconds = Math.floor((Date.now() - started) / 1000)
    return (
      <div className="ml-auto flex items-center gap-1">
        <IconButton icon={Close} iconSize={20} label={m("voice.cancel")} className={cx(className, "text-fg-muted")} onPress={cancel} />
        <span role="status" className="sr-only">{m("voice.listening")}</span>
        <span aria-hidden className="flex h-5 items-center gap-0.5">
          {/* biome-ignore lint/suspicious/noArrayIndexKey: bars in fixed places, only their height changes. */}
          {levels.map((level, i) => <span key={i} className="w-0.5 rounded-full bg-fg transition-[height] duration-(--dur-fast) motion-reduce:transition-none" style={{ height: `${Math.max(12, level * 100)}%` }} />)}
        </span>
        <span className="min-w-9 text-center text-small text-fg-secondary tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
        <IconButton icon={Check} iconSize={20} variant="primary" label={m("voice.finish")} className={className} onPress={() => void finish()} />
      </div>
    )
  }
  if (speech?.ready) return <IconButton icon={Mic} iconSize={20} label={m("voice.dictate")} className={cx(className, "ml-auto text-fg-muted")} onPress={() => void press()} />
  const percent = `${Math.round((loading?.progress ?? 0) * 100)}%`
  return (
    <Menu isOpen={offering} onOpenChange={(open) => (open ? void press() : setOffering(false))} onAction={(id) => void download(id as (typeof OFFERED)[number])} lead="check"
      trigger={loading
        ? <Button variant="ghost" aria-label={m("voice.downloading", { percent })} className="ml-auto h-8 gap-1 px-2 text-small text-fg-muted tabular-nums touch:h-11"><Mic size={20} aria-hidden />{percent}</Button>
        : <IconButton icon={Mic} iconSize={20} label={m("voice.dictate")} className={cx(className, "ml-auto text-fg-muted")} />}
      items={[
        { type: "section", label: m("voice.offer") },
        ...(speech?.models ?? []).filter((model) => OFFERED.some((id) => id === model.id) || model.downloading).map((model) => ({
          id: model.id,
          label: m(`voice.${model.id as (typeof OFFERED)[number]}`),
          hint: m(`voice.${model.id as (typeof OFFERED)[number]}.hint`),
          trailing: model.downloading ? percent : `${model.sizeMb} MB`,
          disabled: !!loading
        }))
      ]} />
  )
}
