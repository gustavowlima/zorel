// "Quit Zorel?": what ⌘Q and the app menu's Quit ask on macOS (apps/desktop/src-tauri/src/shell/quit.rs, which sends the
// two events and quits by itself after a second of ⌘Q held). Taking the first event tells the shell the question is on
// screen; without that the shell quits.
import { Button, Dialog, DialogActions, DialogBody, ProgressMeter } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { platform } from "../platform"
import { defineMessages } from "../state/messages"
import { useShell } from "./store"

const m = defineMessages({
  en: {
    title: "Quit Zorel?",
    stops: "Agents at work will stop.",
    hold: "Keep holding ⌘Q to quit.",
    again: "Press ⌘Q again to quit.",
    cancel: "Cancel",
    quit: "Quit"
  },
  "pt-BR": {
    title: "Sair do Zorel?",
    stops: "Os agentes que estão trabalhando vão parar.",
    hold: "Continue segurando ⌘Q para sair.",
    again: "Aperte ⌘Q de novo para sair.",
    cancel: "Cancelar",
    quit: "Sair"
  }
})

/** The shell's HOLD (quit.rs). */
const HOLD_MS = 1000
const STEP_MS = 100

const quit = () => void platform.call("quit_now").catch((e: unknown) => console.warn("Zorel did not quit", e))

/** The bar under the question while ⌘Q is held; it fills in steps, so it still says how far under reduced motion. */
function HoldProgress() {
  const [share, setShare] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setShare((s) => Math.min(1, s + STEP_MS / HOLD_MS)), STEP_MS)
    return () => clearInterval(timer)
  }, [])
  return <ProgressMeter kind="share" share={share} label={m("hold")} />
}

export function QuitDialog() {
  const { statuses } = useShell()
  const [asked, setAsked] = useState<"held" | "released">()
  // The question on screen, for the listener: when it opened, and whether the shell can tell a new press from a held key.
  const open = useRef<{ at: number; keyRead: boolean } | undefined>(undefined)

  useEffect(() => {
    const onAsk = (event: Event) => {
      event.preventDefault()
      const { held } = (event as CustomEvent<{ held: boolean }>).detail
      if (!open.current) {
        open.current = { at: Date.now(), keyRead: held }
        setAsked(held ? "held" : "released")
      } else if (open.current.keyRead || Date.now() - open.current.at >= HOLD_MS) quit() // sooner, it may be the same press repeating
    }
    const onReleased = () => setAsked((now) => now && "released")
    window.addEventListener("zorel:quit", onAsk)
    window.addEventListener("zorel:quit-released", onReleased)
    return () => {
      window.removeEventListener("zorel:quit", onAsk)
      window.removeEventListener("zorel:quit-released", onReleased)
    }
  }, [])

  const close = () => {
    open.current = undefined
    setAsked(undefined)
  }

  if (!asked) return null
  return (
    <Dialog title={m("title")} isOpen onClose={close} size="sm">
      {[...statuses.values()].some((s) => s.state === "running") && <DialogBody>{m("stops")}</DialogBody>}
      <div className="flex flex-col gap-2">
        <DialogBody>{m(asked === "held" ? "hold" : "again")}</DialogBody>
        {/* Its height stays when the key is let go, so the buttons don't move under the pointer. */}
        <div className="h-1.5">{asked === "held" && <HoldProgress />}</div>
      </div>
      <DialogActions>
        <Button variant="ghost" onPress={close}>{m("cancel")}</Button>
        <Button variant="danger" autoFocus onPress={quit}>{m("quit")}</Button>
      </DialogActions>
    </Dialog>
  )
}
