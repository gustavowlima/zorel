// The speech model whatever listens needs: asked for at the press, with a menu to download one when there is none. One for
// the whole server, shared by dictation, WhatsApp's voice messages and the meetings.
import { t } from "@zorel/i18n"
import { Menu, type MenuProps } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { engine } from "../../../engine"
import { m } from "./messages"

type Speech = Awaited<ReturnType<typeof engine.meetings.dictation>>

/** The best and the light one; the others are in Settings, Meetings. */
const OFFERED = ["parakeet-v3", "whisper-base"] as const
type Offered = (typeof OFFERED)[number]

interface SpeechModelProps {
  /** There is a model. `fresh`: it has just finished downloading. */
  onReady: (fresh: boolean) => void
  /** What the person should know; null clears it. */
  onNote: (note: string | null) => void
}

export function useSpeechModel({ onReady, onNote }: SpeechModelProps) {
  const [speech, setSpeech] = useState<Speech>()
  const [offering, setOffering] = useState(false)
  const asking = useRef(false)
  const gone = useRef(false)
  const latest = useRef({ onReady, onNote })
  latest.current = { onReady, onNote }
  const loading = speech?.models.find((model) => model.downloading)

  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
    }
  }, [])

  // The first press asks the server; the next ones only have it load the model meanwhile.
  const press = async () => {
    onNote(null)
    if (speech?.ready) {
      void engine.meetings.dictation().catch(() => undefined)
      return onReady(false)
    }
    if (asking.current) return // a second press before the answer would start twice
    asking.current = true
    try {
      const now = await engine.meetings.dictation()
      if (gone.current) return
      setSpeech(now)
      if (now.ready) return onReady(false)
      if (now.canDownload || now.models.some((model) => model.downloading)) setOffering(true)
      else onNote(m("voice.askAdmin"))
    } catch {
      if (!gone.current) onNote(t("common.loadFailed"))
    } finally {
      asking.current = false
    }
  }

  const download = async (id: Offered) => {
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
      if (now.ready) latest.current.onReady(true)
      else latest.current.onNote(m("voice.downloadFailed"))
    }, () => undefined), 1000)
    return () => clearInterval(timer)
  }, [loading?.id])

  return {
    ready: speech?.ready === true,
    /** How much is downloaded, while it is. */
    percent: loading && `${Math.round((loading.progress ?? 0) * 100)}%`,
    press,
    /** The model may be gone: the next press asks again. */
    forget: () => setSpeech(undefined),
    menu: { speech, offering, close: () => setOffering(false), press, download }
  }
}

/** The download offer, on the button that needs the model. */
export function SpeechModelMenu({ model: { menu, percent }, offer, trigger }: { model: ReturnType<typeof useSpeechModel>; offer: string; trigger: MenuProps["trigger"] }) {
  return (
    <Menu isOpen={menu.offering} onOpenChange={(open) => (open ? void menu.press() : menu.close())} onAction={(id) => void menu.download(id as Offered)} lead="check" trigger={trigger}
      items={[
        { type: "section", label: offer },
        ...(menu.speech?.models ?? []).filter((model) => OFFERED.some((id) => id === model.id) || model.downloading).map((model) => ({
          id: model.id,
          label: m(`voice.${model.id as Offered}`),
          hint: m(`voice.${model.id as Offered}.hint`),
          trailing: model.downloading ? percent : `${model.sizeMb} MB`,
          disabled: percent !== undefined
        }))
      ]} />
  )
}
