// Settings › Suggestions (GPUI suggestions.rs, spec 030): one switch that makes the engine look at the person's own
// connector accounts each weekday morning and leave ideas in Tasks › Today. The engine creates or pauses the routine.
import { t } from "@zorel/i18n"
import { Button, Note, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router"
import { SetStack } from "./parts.tsx"
import { engine } from "../../engine.ts"

export default function Suggestions() {
  const navigate = useNavigate()
  // null: not answered yet; the engine's null ("never answered") is off too.
  const [on, setOn] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)

  const read = () =>
    engine.settings.suggestions().then((s) => setOn(s.enabled ?? false)).catch((e) => {
      console.error("suggestions: read", e)
      setFailed(true)
    })
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once on mount; read is a new closure every render
  useEffect(() => void read(), [])

  // The switch shows the choice at once; the engine's answer puts it right when the write failed.
  const set = (enabled: boolean) => {
    setOn(enabled)
    setFailed(false)
    engine.settings.setSuggestions(enabled).then((s) => setOn(s.enabled ?? false)).catch((e) => {
      console.error("suggestions: save", e)
      setFailed(true)
      void read()
    })
  }

  return (
    <SetStack>
      {failed && <Note tone="danger">{t("common.loadFailed")}</Note>}
      <SettingsGroup title={t("suggest.title")}>
        <SettingRow title={t("suggest.settings.toggle")} hint={t("suggest.settings.toggleHint")} control={<Switch aria-label={t("suggest.settings.toggle")} isSelected={on ?? false} isDisabled={on === null && !failed} onChange={set}>{""}</Switch>} />
        <SettingRow title={t("suggest.settings.when")} hint={t("suggest.settings.whenHint")} />
      </SettingsGroup>
      <SettingsGroup title={t("suggest.settings.privacy")}>
        <SettingRow
          title={t("suggest.settings.privacyTitle")}
          hint={t("suggest.settings.privacyHint")}
          control={<Button variant="secondary" size="sm" onPress={() => navigate("/settings/connectors")}>{t("suggest.settings.connectors")}</Button>}
        />
      </SettingsGroup>
    </SetStack>
  )
}
