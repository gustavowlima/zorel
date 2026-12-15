// Settings › Appearance (GPUI accent.rs and the appearance group): the action colour (the default blue first, a few
// presets, or a colour typed as #rrggbb), the language and whether the steps of a working agent are listed. Each applies at
// once and is kept on this computer. The app is dark only for now, so this section has no way in from the nav.
import { t } from "@zorel/i18n"
import { Button, Field, Note, SettingRow, SettingsGroup, Switch, cx } from "@zorel/ui"
import { useState } from "react"
import { DEFAULT_ACCENT, PRESET_ACCENTS, chooseAccent } from "./accent.ts"
import { LanguageSelect } from "./general.tsx"
import { SetStack } from "./parts.tsx"
import { defineMessages } from "../../state/messages"
import { applyMotion, liveStepsFolded, motionOn, saveLiveStepsFolded, saveMotion, savedAccent } from "./local-prefs.ts"

const text = defineMessages({
  en: { motion: "Animations and transitions", motionHint: "Small motions when screens, menus and dialogs open and when you press things. Turn off for a still interface." },
  "pt-BR": { motion: "Animações e transições", motionHint: "Pequenos movimentos ao abrir telas, menus e diálogos e ao pressionar itens. Desative para uma interface estática." }
})

export default function Appearance() {
  const [accent, setAccent] = useState(savedAccent)
  const [typed, setTyped] = useState(savedAccent() || DEFAULT_ACCENT)
  const [refusal, setRefusal] = useState<"format" | "contrast" | null>(null)
  const [folded, setFolded] = useState(liveStepsFolded)
  const [motion, setMotion] = useState(motionOn)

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
      <button key={hex ?? "default"} type="button" className={cx("size-6 cursor-pointer rounded-full border-2 border-transparent p-0", chosen && "ring-2 ring-fg")} style={{ background: hex ?? "var(--color-accent)" }} aria-label={label} aria-pressed={chosen} onClick={() => choose(hex ?? "")} />
    )
  }

  return (
    <SetStack>
      <SettingsGroup title={t("appearance.title")}>
        <SettingRow
          title={t("appearance.accent")}
          hint={t("appearance.accentHint")}
          control={<div className="flex gap-2">{[null, ...PRESET_ACCENTS].map(swatch)}</div>}
          actions={
            <div className="flex flex-none items-center gap-2">
              <Field label={t("appearance.accent")} hideLabel value={typed} onChange={setTyped} onBlur={() => typed.trim() !== (accent || DEFAULT_ACCENT) && choose(typed)} onKeyDown={(e) => e.key === "Enter" && choose(typed)} isInvalid={refusal !== null} />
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
        <SettingRow
          title={text("motion")}
          hint={text("motionHint")}
          control={<Switch aria-label={text("motion")} isSelected={motion} onChange={(on) => { setMotion(on); saveMotion(on); applyMotion(on) }}>{""}</Switch>}
        />
      </SettingsGroup>
    </SetStack>
  )
}
