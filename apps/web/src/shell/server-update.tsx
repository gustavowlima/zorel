// A newer Zorel for the team's server: what an admin is told, and its update. Where the server's machine has the update
// service, Update asks for it here and this follows it until the new version answers (then the page opens again, in the
// new version). Without it, the notice ends in a command to paste in the server's terminal.
import { t } from "@zorel/i18n"
import { Banner, Button, Dialog, DialogActions, DialogBody, SettingRow } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { engine } from "../engine"
import { defineMessages } from "../state/messages"
import { updatePrefs, usePrefs } from "./prefs"
import { UpdateCard } from "./update-card"

export const UPDATE_COMMAND = "curl -fsSL https://zorel.dev/server | sh"
const CHECK_MS = 6 * 60 * 60 * 1000 // a tab left open for days still hears of it
const FOLLOW_MS = 2000
const COPIED_MS = 4000

const m = defineMessages({
  en: {
    recordingOne: "A call is being recorded now",
    recordingMany: "{count} calls are being recorded now",
    after: "Update when it ends",
    now: "Update now",
    waiting: "Updates once the call being recorded ends and its notes are written.",
    title: "Zorel {version}",
    fresh: "New version",
    waitingTitle: "Will update",
    waitingDetail: "After the call",
    downloadingTitle: "Downloading {version}",
    downloadingDetail: "You can keep working",
    installingTitle: "Installing {version}",
    installingDetail: "Back in about a minute",
    failedTitle: "Didn't update",
    failedDetail: "Nothing was lost",
    why: "Why"
  },
  "pt-BR": {
    recordingOne: "Uma reunião está sendo gravada agora",
    recordingMany: "{count} reuniões estão sendo gravadas agora",
    after: "Atualizar quando terminar",
    now: "Atualizar agora",
    waiting: "Atualiza quando a reunião em gravação terminar e as notas estiverem prontas.",
    title: "Zorel {version}",
    fresh: "Versão nova",
    waitingTitle: "Vai atualizar",
    waitingDetail: "Após a reunião",
    downloadingTitle: "Baixando {version}",
    downloadingDetail: "Pode continuar trabalhando",
    installingTitle: "Instalando {version}",
    installingDetail: "Volta em cerca de 1 minuto",
    failedTitle: "Não atualizou",
    failedDetail: "Nada mudou",
    why: "Motivo"
  }
})

type Version = Awaited<ReturnType<typeof engine.settings.serverVersion>>
const underWay = (v: Version | undefined) => v?.update?.state === "downloading" || v?.update?.state === "installing"

/** The page again, in the version that now serves it. */
export const page = { reload: () => location.reload() }

/** The server's version: undefined until read, and for whoever may not know it (a member, the desktop's own engine). */
function useServerVersion() {
  const [version, setVersion] = useState<Version>()
  const updating = underWay(version) || version?.waiting === true
  useEffect(() => {
    // While it updates there are moments with no server to ask: what was last known stays.
    const read = () => void engine.settings.serverVersion().then(setVersion, (e: unknown) => console.debug("server version: not for this person, or unreachable", e))
    read()
    const timer = setInterval(read, updating ? FOLLOW_MS : CHECK_MS)
    return () => clearInterval(timer)
  }, [updating])
  const before = useRef<string | null>(undefined) // the version in use when the update began
  useEffect(() => {
    if (!version) return
    if (underWay(version)) before.current ??= version.current
    else if (before.current && version.current !== before.current) page.reload()
    else before.current = undefined
  }, [version])
  return { version: version?.current ? { ...version, current: version.current } : undefined, setVersion }
}

/** Copies a command to paste in a terminal, and says so for a moment (`done`). */
export function useCopyCommand(command: string, done: string) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = () => void navigator.clipboard.writeText(command).then(() => setCopied(true), (e: unknown) => console.error("copy the update command:", e))
  return { label: copied ? done : t("serverUpdate.copy"), copy }
}

/** What to say of the server's version and the one step there is: update it here, or copy the command. */
export function useServerUpdate() {
  const { version, setVersion } = useServerVersion()
  const command = useCopyCommand(UPDATE_COMMAND, t("serverUpdate.copied"))
  const [open, setOpen] = useState<"confirm" | "why">()
  const [refused, setRefused] = useState(false)
  if (!version) return undefined
  const { update, latest } = version
  const waiting = version.waiting === true
  const updating = underWay(version)
  const ended = version.behind && !waiting && (update?.state === "undone" || update?.state === "failed") ? update : undefined
  const recording = version.recording?.count ? version.recording : undefined
  const close = () => setOpen(undefined)
  const ask = (when: "now" | "after_calls" | "cancel") => {
    close()
    setRefused(false)
    engine.settings.updateServer(when).then(setVersion, (e: unknown) => {
      console.error("server update: not asked", e)
      setRefused(true)
    })
  }
  // A call may have started since the version was last read: the question is asked with what is true now.
  const confirm = () => engine.settings.serverVersion().then(setVersion, (e: unknown) => console.warn("server version: not read again", e)).finally(() => setOpen("confirm"))
  const state = update?.state === "installing" ? "installing" as const : updating ? "downloading" as const : waiting ? "waiting" as const : refused || ended ? "failed" as const : "ready" as const
  const progress = state === "waiting" ? m("waiting") : updating ? t(state === "installing" ? "serverUpdate.installing" : "serverUpdate.downloading") : refused ? t("serverUpdate.askFailed") : ended && t(ended.state === "undone" ? "serverUpdate.undone" : "serverUpdate.failed")
  return {
    ...version,
    state,
    updating,
    trouble: state === "failed",
    /** How the update goes or went; undefined when there is nothing of it to say. */
    progress,
    action: !version.behind || updating ? undefined
      : waiting ? { label: t("common.cancel"), run: () => ask("cancel") }
      : !update ? { label: command.label, run: command.copy }
      : ended?.reason ? { label: t("serverUpdate.why"), run: () => setOpen("why") }
      : { label: t("serverUpdate.update"), run: () => void confirm() },
    dialog: (
      <>
        <Dialog title={t("serverUpdate.confirmTitle", { version: latest ?? "" })} isOpen={open === "confirm"} onClose={close} size={recording ? "md" : "sm"}>
          {recording && (
            <DialogBody className="font-medium text-fg">
              {recording.count === 1 ? m("recordingOne") : m("recordingMany", { count: recording.count })}{recording.titles.length > 0 && `: ${recording.titles.join(", ")}`}.
            </DialogBody>
          )}
          {(["confirm", "confirmWork", "confirmBack"] as const).map((line) => <DialogBody key={line}>{t(`serverUpdate.${line}`)}</DialogBody>)}
          <DialogActions>
            <Button onPress={close}>{t("common.cancel")}</Button>
            {recording && <Button onPress={() => ask("now")}>{m("now")}</Button>}
            <Button variant="primary" autoFocus onPress={() => ask(recording ? "after_calls" : "now")}>{recording ? m("after") : t("serverUpdate.update")}</Button>
          </DialogActions>
        </Dialog>
        <Dialog title={t("serverUpdate.whyTitle")} isOpen={open === "why"} onClose={close} closeLabel={t("common.close")}>
          <pre className="m-0 max-h-80 overflow-auto rounded-block bg-code px-2.5 py-1.5 font-mono text-small leading-small wrap-anywhere whitespace-pre-wrap text-fg-secondary">{ended?.reason}</pre>
          <DialogActions>
            <Button onPress={() => void confirm()}>{t("serverUpdate.again")}</Button>
          </DialogActions>
        </Dialog>
      </>
    )
  }
}

/** The update as a notice: undefined when there is none, or this version's was dismissed. One under way, or waiting, always shows. */
function useNotice() {
  const server = useServerUpdate()
  const dismissed = usePrefs().dismissedServerVersion
  if (!server?.latest) return undefined
  const { latest } = server
  const going = server.updating || server.state === "waiting"
  if (!going && (!server.behind || latest === dismissed)) return undefined
  return { ...server, latest, dismiss: going ? undefined : { label: t("serverUpdate.dismiss"), run: () => updatePrefs(() => ({ dismissedServerVersion: latest })) } }
}

const CARD = {
  ready: { look: "ready", title: "title", detail: "fresh" },
  waiting: { look: "waiting", title: "waitingTitle", detail: "waitingDetail" },
  downloading: { look: "busy", title: "downloadingTitle", detail: "downloadingDetail" },
  installing: { look: "busy", title: "installingTitle", detail: "installingDetail" },
  failed: { look: "failed", title: "failedTitle", detail: "failedDetail" }
} as const

/** In the sidebar while a newer version is out. */
export function ServerUpdateCard({ folded }: { folded: boolean }) {
  const server = useNotice()
  if (!server) return null
  const { look, title, detail } = CARD[server.state]
  return (
    <>
      <UpdateCard folded={folded} state={look} title={m(title, { version: server.latest })} detail={m(detail)} action={server.action && server.state === "failed" && server.update?.reason ? { ...server.action, label: m("why") } : server.action} dismiss={server.dismiss} />
      {server.dialog}
    </>
  )
}

/** The same above the screen, where there is no sidebar (the phone's layout). */
export function ServerUpdateBanner() {
  const server = useNotice()
  if (!server) return null
  return (
    <>
      <Banner tone={server.trouble ? "warning" : "info"} {...(server.action && { action: server.action.label, onAction: server.action.run })} {...(server.dismiss && { dismissLabel: server.dismiss.label, onDismiss: server.dismiss.run })} className="mb-2 min-h-12 flex-none rounded-card border phone:mx-3">
        {server.progress || t("serverUpdate.banner", { version: server.latest })}
      </Banner>
      {server.dialog}
    </>
  )
}

/** The same in Settings, where it is found again after being dismissed. */
export function ServerVersionRow({ server }: { server: NonNullable<ReturnType<typeof useServerUpdate>> }) {
  const version = server.latest ?? ""
  const hint = server.progress || (server.behind ? (server.update ? t("serverUpdate.behindHere", { version }) : t("serverUpdate.behind", { version, command: UPDATE_COMMAND })) : server.latest ? t("serverUpdate.latest") : t("serverUpdate.unknown"))
  return (
    <>
      <SettingRow title={t("serverUpdate.row", { version: server.current })} hint={hint} control={server.action && <Button variant="secondary" size="sm" onPress={server.action.run}>{server.action.label}</Button>} />
      {server.dialog}
    </>
  )
}
