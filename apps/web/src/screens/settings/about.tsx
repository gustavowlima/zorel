// Updates: the version, what the last check said, and Check now (the shell's update model).
import { t } from "@zorel/i18n"
import { Button, SettingRow, SettingsGroup } from "@zorel/ui"
import { Check } from "@zorel/icons"
import { useEffect, useState } from "react"
import { platform } from "../../platform"
import { platformText } from "../../platform/messages"
import { ServerVersionRow } from "../../shell/server-update"
import { InlineStatus, logFailure } from "./parts.tsx"
import { shell, type UpdateAnswer } from "./shell.ts"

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
    case "noFeed": return t("appearance.checkNoFeed")
  }
}

export function AboutGroup() {
  const [about, setAbout] = useState<About>("idle")
  const [version, setVersion] = useState("")

  useEffect(() => {
    shell.appVersion().then(setVersion).catch(logFailure("about: version"))
  }, [])

  const canCheck = platform.supports("updates")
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
        hint={canCheck ? aboutHint(about) : platformText("desktopOnly")}
        control={
          <>
            {about === "latest" && (
              <InlineStatus tone="ok"><Check size={16} aria-hidden /> {t("appearance.upToDate")}</InlineStatus>
            )}
            <Button variant="secondary" size="sm" isDisabled={!canCheck || about === "checking"} onPress={check}>{t("settings.general.updates.check")}</Button>
          </>
        }
      />
      <ServerVersionRow />
    </SettingsGroup>
  )
}
