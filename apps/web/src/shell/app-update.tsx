// A newer Zorel for this computer (apps/desktop/src-tauri/src/shell/updates.rs): the shell downloads it by itself and
// says when it is ready; it is installed only when the person presses Restart, here or in Settings › Updates.
import { Banner, Button, ConfirmDialog } from "@zorel/ui"
import { useEffect, useState } from "react"
import { platform } from "../platform"
import { defineMessages } from "../state/messages"
import { useShell } from "./store"
import { UpdateCard } from "./update-card"

const m = defineMessages({
  en: {
    ready: "Zorel {version} is ready.",
    readyTitle: "Zorel {version}",
    readyDetail: "Ready to use",
    failedTitle: "Didn't install",
    failedDetail: "Try again",
    short: "Restart",
    failed: "Couldn't install Zorel {version}. Try again.",
    restart: "Restart now",
    installing: "Installing…",
    later: "Later",
    title: "Restart Zorel?",
    stops: "Agents at work will stop.",
    cancel: "Cancel"
  },
  "pt-BR": {
    ready: "O Zorel {version} está pronto.",
    readyTitle: "Zorel {version}",
    readyDetail: "Pronto para usar",
    failedTitle: "Não instalou",
    failedDetail: "Tente de novo",
    short: "Reiniciar",
    failed: "Não deu para instalar o Zorel {version}. Tente de novo.",
    restart: "Reiniciar agora",
    installing: "Instalando…",
    later: "Depois",
    title: "Reiniciar o Zorel?",
    stops: "Os agentes que estão trabalhando vão parar.",
    cancel: "Cancelar"
  }
})

/** What the shell said of a download: the version that is ready, or null when it didn't arrive. */
export function onUpdate(listener: (version: string | null) => void): () => void {
  const on = (event: Event) => listener((event as CustomEvent<string | null>).detail)
  window.addEventListener("zorel:update", on)
  return () => window.removeEventListener("zorel:update", on)
}

/** The version waiting for a restart (undefined: none), what to say of it, and the restart, which asks first while an agent works. */
export function useAppUpdate() {
  const { statuses } = useShell()
  const [version, setVersion] = useState<string>()
  const [state, setState] = useState<"ready" | "asking" | "installing" | "failed">("ready")
  useEffect(() => {
    if (!platform.supports("updates")) return
    const off = onUpdate((ready) => { if (ready) setVersion(ready) })
    platform.call<string | null>("update_ready").then((ready) => { if (ready) setVersion(ready) }, (e: unknown) => console.warn("update: ready", e))
    return off
  }, [])
  const install = () => {
    setState("installing")
    platform.call("update_install").catch((e: unknown) => {
      console.error("update: install", e)
      setState("failed")
    })
  }
  const working = [...statuses.values()].some((s) => s.state === "running")
  return {
    version,
    text: version && m(state === "failed" ? "failed" : "ready", { version }),
    failed: state === "failed",
    installing: state === "installing",
    action: m(state === "installing" ? "installing" : "restart"),
    restart: () => { if (state !== "installing") working ? setState("asking") : install() },
    dialog: <ConfirmDialog title={m("title")} body={m("stops")} action={m("restart")} cancel={m("cancel")} isOpen={state === "asking"} onCancel={() => setState("ready")} onConfirm={install} />
  }
}

/** In the sidebar while a version waits; "Later" hides it until Zorel opens again, and Settings keeps it. */
export function AppUpdateCard({ folded }: { folded: boolean }) {
  const update = useAppUpdate()
  const [later, setLater] = useState<string>()
  if (!update.version || update.version === later) return null
  return (
    <>
      <UpdateCard
        folded={folded}
        state={update.installing ? "busy" : update.failed ? "failed" : "ready"}
        title={m(update.failed ? "failedTitle" : "readyTitle", { version: update.version })}
        detail={update.installing ? m("installing") : m(update.failed ? "failedDetail" : "readyDetail")}
        action={update.installing ? undefined : { label: m("short"), run: update.restart }}
        dismiss={update.installing ? undefined : { label: m("later"), run: () => setLater(update.version) }}
      />
      {update.dialog}
    </>
  )
}

/** The same above the screen, where there is no sidebar (the phone's layout). */
export function AppUpdateBanner() {
  const update = useAppUpdate()
  const [later, setLater] = useState<string>()
  if (!update.version || update.version === later) return null
  return (
    <>
      <Banner tone={update.failed ? "warning" : "info"} action={update.action} onAction={update.restart} dismissLabel={m("later")} onDismiss={() => setLater(update.version)} className="mb-2 flex-none rounded-card border phone:mx-3">{update.text}</Banner>
      {update.dialog}
    </>
  )
}

/** The restart in Settings › Updates. */
export function RestartButton({ update }: { update: ReturnType<typeof useAppUpdate> }) {
  return <><Button size="sm" onPress={update.restart}>{update.action}</Button>{update.dialog}</>
}
