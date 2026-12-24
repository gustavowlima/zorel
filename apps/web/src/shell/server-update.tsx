// A newer Zorel for the team's server: what an admin is told and the command that installs it. The server never updates
// itself (that takes root on its machine), so the notice ends in a command to paste there.
import { t } from "@zorel/i18n"
import { Banner, Button, SettingRow } from "@zorel/ui"
import { useEffect, useState } from "react"
import { engine } from "../engine"
import { updatePrefs, usePrefs } from "./prefs"

export const UPDATE_COMMAND = "curl -fsSL https://zorel.dev/server | sh"
const CHECK_MS = 6 * 60 * 60 * 1000 // a tab left open for days still hears of it
const COPIED_MS = 4000

type Version = Awaited<ReturnType<typeof engine.settings.serverVersion>>

/** The server's version: undefined until read, and for whoever may not know it (a member, the desktop's own engine). */
function useServerVersion(): (Version & { current: string }) | undefined {
  const [version, setVersion] = useState<Version>()
  useEffect(() => {
    const read = () => void engine.settings.serverVersion().then(setVersion, (e: unknown) => console.debug("server version: not for this person, or unreachable", e))
    read()
    const timer = setInterval(read, CHECK_MS)
    return () => clearInterval(timer)
  }, [])
  return version?.current ? { ...version, current: version.current } : undefined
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

/** Above every screen while a newer version is out; dismissed once per version. */
export function ServerUpdateBanner() {
  const version = useServerVersion()
  const dismissed = usePrefs().dismissedServerVersion
  const command = useCopyCommand(UPDATE_COMMAND, t("serverUpdate.copied"))
  if (!version?.behind || !version.latest || version.latest === dismissed) return null
  const latest = version.latest
  return (
    <Banner action={command.label} onAction={command.copy} dismissLabel={t("serverUpdate.dismiss")} onDismiss={() => updatePrefs(() => ({ dismissedServerVersion: latest }))} className="mb-2 flex-none rounded-card border">
      {t("serverUpdate.banner", { version: latest })}
    </Banner>
  )
}

/** The same in Settings, where it is found again after being dismissed. */
export function ServerVersionRow() {
  const version = useServerVersion()
  const command = useCopyCommand(UPDATE_COMMAND, t("serverUpdate.copied"))
  if (!version) return null
  const hint = version.behind ? t("serverUpdate.behind", { version: version.latest ?? "", command: UPDATE_COMMAND }) : version.latest ? t("serverUpdate.latest") : t("serverUpdate.unknown")
  return <SettingRow title={t("serverUpdate.row", { version: version.current })} hint={hint} control={version.behind && <Button variant="secondary" size="sm" onPress={command.copy}>{command.label}</Button>} />
}
