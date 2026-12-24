// Startup: opening at login (the system's login item) and keeping the computer awake while plugged in.
import { t } from "@zorel/i18n"
import { SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useEffect, useState } from "react"
import { platform } from "../../platform"
import { platformText } from "../../platform/messages"
import { keepAwake, saveKeepAwake } from "./local-prefs"
import { logFailure } from "./parts"
import { shell } from "./shell"

export function StartupGroup() {
  // null: not read yet, or the shell cannot say (the switch then waits, off).
  const [login, setLogin] = useState<boolean | null>(null)
  const [awake, setAwake] = useState(keepAwake)

  const canLogin = platform.supports("openAtLogin")
  const canAwake = platform.supports("keepAwake")

  useEffect(() => {
    if (!canLogin) return
    shell.opensAtLogin().then(setLogin).catch(logFailure("startup: open at login"))
  }, [canLogin])

  const toggleLogin = (on: boolean) => {
    setLogin(on)
    // The system's answer is the truth: a refused login item puts the switch back.
    shell.setOpensAtLogin(on).then(setLogin).catch((error) => {
      logFailure("startup: open at login")(error)
      setLogin(!on)
    })
  }
  const toggleAwake = (on: boolean) => {
    setAwake(on)
    saveKeepAwake(on)
    shell.setKeepAwake(on).catch(logFailure("startup: keep awake"))
  }

  return (
    <SettingsGroup title={t("settings.general.startup.group")} {...(!canLogin && !canAwake && { hint: platformText("desktopOnly") })}>
      <SettingRow
        title={t("settings.general.startup.login")}
        hint={canLogin ? t("appearance.openAtLoginHint") : undefined}
        control={<Switch aria-label={t("settings.general.startup.login")} isSelected={login ?? false} isDisabled={!canLogin || login === null} onChange={toggleLogin}>{""}</Switch>}
      />
      <SettingRow
        title={t("settings.general.startup.awake")}
        hint={canAwake ? t("settings.general.startup.awakeHint") : undefined}
        control={<Switch aria-label={t("settings.general.startup.awake")} isSelected={canAwake && awake} isDisabled={!canAwake} onChange={toggleAwake}>{""}</Switch>}
      />
    </SettingsGroup>
  )
}
