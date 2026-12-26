// Updates: the version, what the last check said, Check now, and Restart once a new version is here. A build with no feed can't
// update itself: in place of a check that finds nothing, the official install command (it updates too) to copy.
import { t } from "@zorel/i18n"
import { Button, SettingRow, SettingsGroup, cx } from "@zorel/ui"
import { Check } from "@zorel/icons"
import { useEffect, useState } from "react"
import { platform } from "../../platform"
import { IS_MAC } from "../../platform/is-mac"
import { platformText } from "../../platform/messages"
import { onUpdate, RestartButton, useAppUpdate } from "../../shell/app-update"
import { ServerVersionRow, useCopyCommand } from "../../shell/server-update"
import { defineMessages } from "../../state/messages"
import { InlineStatus, MONO, logFailure } from "./parts"
import { shell, type UpdateAnswer } from "./shell"

const SITE = "https://zorel.dev"
const IS_WINDOWS = !IS_MAC && /^win/i.test(navigator.platform ?? "")
const INSTALL = IS_WINDOWS ? `irm ${SITE}/install.ps1 | iex` : `curl -fsSL ${SITE}/install | sh`

const m = defineMessages({
  en: {
    terminal: "This version can't update itself. To update, quit Zorel and run this command in the terminal. Your data stays.",
    powershell: "This version can't update itself. To update, quit Zorel and run this command in PowerShell. Your data stays.",
    copied: "Copied",
    site: "Open zorel.dev"
  },
  "pt-BR": {
    terminal: "Esta versão não consegue se atualizar sozinha. Para atualizar, feche o Zorel e rode este comando no terminal. Os seus dados ficam.",
    powershell: "Esta versão não consegue se atualizar sozinha. Para atualizar, feche o Zorel e rode este comando no PowerShell. Os seus dados ficam.",
    copied: "Copiado",
    site: "Abrir zorel.dev"
  }
})

/** Not asked yet, asking, or what the feed answered. */
export type About = "idle" | "checking" | UpdateAnswer

/** What About says under the version: the state of the last check. */
function aboutHint(about: About): string {
  switch (about) {
    case "idle": return t("appearance.versionHint")
    case "checking": return t("appearance.checking")
    case "latest": return t("settings.general.updates.latest")
    case "found": return t("appearance.updateFound")
    case "failed": return t("appearance.checkFailed")
    case "unsupported": return t("appearance.checkUnsupported")
    case "noFeed": return m(IS_WINDOWS ? "powershell" : "terminal")
  }
}

export function AboutGroup() {
  const [about, setAbout] = useState<About>("idle")
  const [version, setVersion] = useState("")

  useEffect(() => {
    shell.appVersion().then(setVersion).catch(logFailure("about: version"))
  }, [])

  const update = useAppUpdate()
  const canCheck = platform.supports("updates")
  // "On its way" ends when the version arrives (useAppUpdate) or doesn't.
  useEffect(() => onUpdate((version) => { if (!version) setAbout((now) => (now === "found" ? "failed" : now)) }), [])
  // Known at once and without asking the feed, so a check that can't find anything is never offered.
  useEffect(() => {
    if (canCheck) shell.updateSource().then((source) => { if (source !== "ready") setAbout(source) }, logFailure("about: update source"))
  }, [canCheck])
  const check = () => {
    // A check already running is not started again.
    if (about === "checking") return
    setAbout("checking")
    shell.checkUpdates().then(setAbout).catch((error) => {
      logFailure("about: check")(error)
      setAbout("failed")
    })
  }

  return (
    <SettingsGroup title={t("settings.general.updates.group")}>
      <SettingRow
        title={t("settings.general.updates.version", { version })}
        hint={update.text ?? (canCheck ? aboutHint(about) : platformText("desktopOnly"))}
        control={update.version ? <RestartButton update={update} /> : (
          <>
            {about === "latest" && (
              <InlineStatus tone="ok"><Check size={16} aria-hidden /> {t("appearance.upToDate")}</InlineStatus>
            )}
            {about === "noFeed" ? (
              <Button variant="link" className="px-0!" onPress={() => void shell.openExternal(SITE).catch(logFailure("about: site"))}>{m("site")}</Button>
            ) : about !== "unsupported" && (
              <Button variant="secondary" size="sm" isDisabled={!canCheck || about === "checking"} onPress={check}>{t("settings.general.updates.check")}</Button>
            )}
          </>
        )}
      />
      {about === "noFeed" && <InstallCommandRow />}
      <ServerVersionRow />
    </SettingsGroup>
  )
}

function InstallCommandRow() {
  const command = useCopyCommand(INSTALL, m("copied"))
  return <SettingRow title={<code className={cx("select-text text-small", MONO)}>{INSTALL}</code>} control={<Button variant="secondary" size="sm" onPress={command.copy}>{command.label}</Button>} />
}
