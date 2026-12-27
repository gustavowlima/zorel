// Settings › General › Desktop notifications (GPUI notify.rs): on or off for this computer, a test that shows one like the
// real ones, and the system's page for Zorel where there is one; the chime has its own switch and a Listen button. Both
// settings live in the shell (it reads them before it shows a notice or plays the chime).
import { t } from "@zorel/i18n"
import { Button, Note, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { platform } from "../../platform"
import { shell, type NotifyPrefs } from "./shell"
import { logFailure } from "./parts"
import { installWay } from "../../platform/web-app"
import { defineMessages } from "../../state/messages"

const m = defineMessages({
  en: { installFirst: "On an iPhone or iPad, notices only work with Zorel on the Home Screen: tap Share, then Add to Home Screen, and turn them on there." },
  "pt-BR": { installFirst: "No iPhone e no iPad, os avisos só funcionam com o Zorel na Tela de Início: toque em Compartilhar, depois em Adicionar à Tela de Início, e ative por lá." }
})

/** Notices are on unless the shell says off; the chime is off unless it says on (the web's defaults). */
export const DEFAULT_NOTIFY: NotifyPrefs = { enabled: true, sound: false }

/** How long "Sent" / "Playing…" stays on a button before it goes back to its name. */
const FEEDBACK_MS = 1500

type Phase = "idle" | "done" | "failed"

/** A small action that answers: its name, then what happened for a moment (or "failed" until tried again). */
function useAction(run: () => Promise<unknown>, tag: string) {
  const [phase, setPhase] = useState<Phase>("idle")
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const press = () => {
    clearTimeout(timer.current)
    run().then(
      () => {
        setPhase("done")
        timer.current = setTimeout(() => setPhase("idle"), FEEDBACK_MS)
      },
      (error: unknown) => {
        logFailure(tag)(error)
        setPhase("failed")
      }
    )
  }
  return { phase, press }
}

export function NotifyGroup() {
  const [prefs, setPrefs] = useState<NotifyPrefs>(DEFAULT_NOTIFY)
  const [hasSystemPage, setHasSystemPage] = useState(false)
  const [refused, setRefused] = useState(false)
  const test = useAction(() => shell.sendTestNotice(t("app.name"), t("notify.test")), "notify: test")
  const listen = useAction(() => shell.playChime(), "notify: chime")

  useEffect(() => {
    shell.notifyPrefs().then(setPrefs).catch(logFailure("notify: read"))
    if (platform.supports("notifySettingsPage")) shell.hasNotifySettings().then(setHasSystemPage).catch(logFailure("notify: system settings"))
  }, [])

  const save = (next: NotifyPrefs) => {
    setPrefs(next)
    setRefused(false)
    shell.setNotifyPrefs(next).catch((error) => {
      logFailure("notify: save")(error)
      setPrefs(prefs) // the browser said no
      setRefused(true)
    })
  }

  return (
    <SettingsGroup id={t("notify.group")}>
      <SettingRow
        title={t("settings.general.notify.attention")}
        hint={t("settings.general.notify.attentionHint")}
        control={
          <>
            <Button variant="ghost" size="sm" aria-label={t("notify.testLabel")} isDisabled={!prefs.enabled} onPress={test.press}>
              {test.phase === "done" ? t("notify.sent") : t("notify.testShort")}
            </Button>
            <Switch aria-label={t("settings.general.notify.attention")} isSelected={prefs.enabled} onChange={(enabled) => save({ ...prefs, enabled })}>{""}</Switch>
          </>
        }
      />
      <SettingRow
        title={t("settings.general.notify.sound")}
        hint={prefs.enabled ? t("settings.general.notify.soundHint") : t("notify.soundNeedsNotices")}
        control={
          <>
            <Button variant="ghost" size="sm" aria-label={t("notify.listenLabel")} onPress={listen.press}>
              {listen.phase === "done" ? t("notify.playing") : t("notify.listen")}
            </Button>
            <Switch aria-label={t("settings.general.notify.sound")} isSelected={prefs.sound && prefs.enabled} isDisabled={!prefs.enabled} onChange={(sound) => save({ ...prefs, sound })}>{""}</Switch>
          </>
        }
      />
      {hasSystemPage && (
        <SettingRow
          title={t("notify.systemSettings")}
          hint={t("notify.systemHint")}
          control={<Button variant="ghost" size="sm" onPress={() => shell.openNotifySettings().catch(logFailure("notify: open"))}>{t("notify.open")}</Button>}
        />
      )}
      {(refused || test.phase === "failed" || listen.phase === "failed") && <Note tone="danger">{installWay() === "share" ? m("installFirst") : t("notify.failed")}</Note>}
    </SettingsGroup>
  )
}
