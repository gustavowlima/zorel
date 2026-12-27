// A newer Zorel for the team's server: what an admin is told, and its update. Where the server's machine has the update
// service, Update asks for it here and this follows it until the new version answers (then the page opens again, in the
// new version). Without it, the notice ends in a command to paste in the server's terminal.
import { t } from "@zorel/i18n"
import { Banner, Button, Dialog, DialogActions, DialogBody, SettingRow } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { engine } from "../engine"
import { updatePrefs, usePrefs } from "./prefs"

export const UPDATE_COMMAND = "curl -fsSL https://zorel.dev/server | sh"
const CHECK_MS = 6 * 60 * 60 * 1000 // a tab left open for days still hears of it
const FOLLOW_MS = 2000
const COPIED_MS = 4000

type Version = Awaited<ReturnType<typeof engine.settings.serverVersion>>
const underWay = (v: Version | undefined) => v?.update?.state === "downloading" || v?.update?.state === "installing"

/** The page again, in the version that now serves it. */
export const page = { reload: () => location.reload() }

/** The server's version: undefined until read, and for whoever may not know it (a member, the desktop's own engine). */
function useServerVersion() {
  const [version, setVersion] = useState<Version>()
  const updating = underWay(version)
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
  const updating = underWay(version)
  const ended = version.behind && (update?.state === "undone" || update?.state === "failed") ? update : undefined
  const close = () => setOpen(undefined)
  const ask = () => {
    close()
    setRefused(false)
    engine.settings.updateServer().then(setVersion, (e: unknown) => {
      console.error("server update: not asked", e)
      setRefused(true)
    })
  }
  const progress = updating ? t(update?.state === "installing" ? "serverUpdate.installing" : "serverUpdate.downloading") : refused ? t("serverUpdate.askFailed") : ended && t(ended.state === "undone" ? "serverUpdate.undone" : "serverUpdate.failed")
  return {
    ...version,
    updating,
    trouble: refused || !!ended,
    /** How the update goes or went; undefined when there is nothing of it to say. */
    progress,
    action: !version.behind || updating ? undefined : !update ? { label: command.label, run: command.copy } : ended?.reason ? { label: t("serverUpdate.why"), run: () => setOpen("why") } : { label: t("serverUpdate.update"), run: () => setOpen("confirm") },
    dialog: (
      <>
        <Dialog title={t("serverUpdate.confirmTitle", { version: latest ?? "" })} isOpen={open === "confirm"} onClose={close} size="sm">
          {(["confirm", "confirmWork", "confirmBack"] as const).map((line) => <DialogBody key={line}>{t(`serverUpdate.${line}`)}</DialogBody>)}
          <DialogActions>
            <Button onPress={close}>{t("common.cancel")}</Button>
            <Button variant="primary" autoFocus onPress={ask}>{t("serverUpdate.update")}</Button>
          </DialogActions>
        </Dialog>
        <Dialog title={t("serverUpdate.whyTitle")} isOpen={open === "why"} onClose={close} closeLabel={t("common.close")}>
          <pre className="m-0 max-h-80 overflow-auto rounded-block bg-code px-2.5 py-1.5 font-mono text-small leading-small wrap-anywhere whitespace-pre-wrap text-fg-secondary">{ended?.reason}</pre>
          <DialogActions>
            <Button onPress={() => setOpen("confirm")}>{t("serverUpdate.again")}</Button>
          </DialogActions>
        </Dialog>
      </>
    )
  }
}

/** Above every screen while a newer version is out; dismissed once per version. An update under way always shows. */
export function ServerUpdateBanner() {
  const server = useServerUpdate()
  const dismissed = usePrefs().dismissedServerVersion
  if (!server?.latest || (!server.updating && (!server.behind || server.latest === dismissed))) return null
  const latest = server.latest
  return (
    <>
      <Banner tone={server.trouble ? "warning" : "info"} {...(server.action && { action: server.action.label, onAction: server.action.run })} {...(!server.updating && { dismissLabel: t("serverUpdate.dismiss"), onDismiss: () => updatePrefs(() => ({ dismissedServerVersion: latest })) })} className="mb-2 min-h-12 flex-none rounded-card border phone:mx-3">
        {server.progress || t("serverUpdate.banner", { version: latest })}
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
