// Settings › General › Desktop notifications (GPUI notify.rs): on or off for this computer, a test that shows one like the
// real ones, and the system's page for Zorel where there is one; the chime has its own switch and a Listen button. Both
// settings live in the shell (it reads them before it shows a notice or plays the chime).
import { t } from "@zorel/i18n"
import { Button, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useEffect, useState } from "react"
import { platform } from "../../platform"
import { shell, type NotifyPrefs } from "./shell.ts"
import { logFailure } from "./parts.tsx"

/** Notices are on unless the shell says off; the chime is off unless it says on (the web's defaults). */
export const DEFAULT_NOTIFY: NotifyPrefs = { enabled: true, sound: false }

export function NotifyGroup() {
  const [prefs, setPrefs] = useState<NotifyPrefs>(DEFAULT_NOTIFY)
  const [hasSystemPage, setHasSystemPage] = useState(false)

  useEffect(() => {
    shell.notifyPrefs().then(setPrefs).catch(logFailure("notify: read"))
    if (platform.supports("notifySettingsPage")) shell.hasNotifySettings().then(setHasSystemPage).catch(logFailure("notify: system settings"))
  }, [])

  const save = (next: NotifyPrefs) => {
    setPrefs(next)
    shell.setNotifyPrefs(next).catch(logFailure("notify: save"))
  }

  return (
    <SettingsGroup title={t("notify.group")}>
      <SettingRow
        title={t("settings.general.notify.attention")}
        hint={t("settings.general.notify.attentionHint")}
        control={<Switch aria-label={t("settings.general.notify.attention")} isSelected={prefs.enabled} onChange={(enabled) => save({ ...prefs, enabled })}>{""}</Switch>}
        actions={
          prefs.enabled ? (
            <>
              <Button variant="ghost" size="sm" onPress={() => shell.sendTestNotice(t("app.name"), t("notify.test")).catch(logFailure("notify: test"))}>{t("notify.sendTest")}</Button>
              {hasSystemPage && (
                <Button variant="ghost" size="sm" onPress={() => shell.openNotifySettings().catch(logFailure("notify: open"))}>{t("notify.systemSettings")}</Button>
              )}
            </>
          ) : undefined
        }
      />
      <SettingRow
        title={t("settings.general.notify.sound")}
        hint={t("settings.general.notify.soundHint")}
        control={<Switch aria-label={t("settings.general.notify.sound")} isSelected={prefs.sound} onChange={(sound) => save({ ...prefs, sound })}>{""}</Switch>}
        actions={<Button variant="ghost" size="sm" onPress={() => shell.playChime().catch(logFailure("notify: chime"))}>{t("notify.listen")}</Button>}
      />
    </SettingsGroup>
  )
}
