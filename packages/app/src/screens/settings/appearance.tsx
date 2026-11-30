// Settings › Appearance (GPUI accent.rs and the appearance group): the action colour (the default blue first, a few
// presets, or a colour typed as #rrggbb), the language and whether the steps of a working agent are listed. Each applies at
// once and is kept on this computer. The app is dark only for now, so this section has no way in from the nav.
import { t } from "@zorel/i18n"
import { Button, Field, Note, SettingRow, SettingsGroup, Switch } from "@zorel/ui"
import { useState } from "react"
import { DEFAULT_ACCENT, PRESET_ACCENTS, chooseAccent } from "./accent.ts"
import { LanguageSelect } from "./general.tsx"
import { liveStepsFolded, saveLiveStepsFolded, savedAccent } from "./local-prefs.ts"

export default function Appearance() {
  const [accent, setAccent] = useState(savedAccent)
  const [typed, setTyped] = useState(savedAccent() || DEFAULT_ACCENT)
  const [refusal, setRefusal] = useState<"format" | "contrast" | null>(null)
  const [folded, setFolded] = useState(liveStepsFolded)

  const choose = (value: string) => {
    const result = chooseAccent(value)
    if (result.ok) {
      setRefusal(null)
      setAccent(result.hex)
      setTyped(result.hex || DEFAULT_ACCENT)
    } else setRefusal(result.refusal)
  }
  const swatch = (hex: string | null) => {
    const chosen = (hex ?? "") === accent
    const label = hex === null ? t("appearance.accentReset") : `${t("appearance.accent")} ${hex}`
    return (
      <button key={hex ?? "default"} type="button" className={`zr-swatch${chosen ? " is-chosen" : ""}`} style={{ background: hex ?? "var(--color-accent)" }} aria-label={label} aria-pressed={chosen} onClick={() => choose(hex ?? "")} />
    )
  }

  return (
    <div className="zr-set-stack">
      <SettingsGroup title={t("appearance.title")}>
        <SettingRow
          title={t("appearance.accent")}
          hint={t("appearance.accentHint")}
          control={<div className="zr-swatches">{[null, ...PRESET_ACCENTS].map(swatch)}</div>}
          actions={
            <div className="zr-set-control">
              <Field label={t("appearance.accent")} value={typed} onChange={setTyped} onBlur={() => typed.trim() !== (accent || DEFAULT_ACCENT) && choose(typed)} onKeyDown={(e) => e.key === "Enter" && choose(typed)} isInvalid={refusal !== null} />
              <Button variant="ghost" size="sm" onPress={() => choose("")}>{t("appearance.accentReset")}</Button>
            </div>
          }
        />
        {refusal && <Note tone="danger">{refusal === "contrast" ? t("appearance.accentContrast") : t("appearance.accentFormat")}</Note>}
        <SettingRow title={t("appearance.language")} hint={t("appearance.languageHint")} control={<LanguageSelect label={t("appearance.language")} />} />
        <SettingRow
          title={t("appearance.liveSteps")}
          hint={t("appearance.liveStepsHint")}
          control={<Switch aria-label={t("appearance.liveSteps")} isSelected={!folded} onChange={(on) => { setFolded(!on); saveLiveStepsFolded(!on) }}>{""}</Switch>}
        />
      </SettingsGroup>
    </div>
  )
}
