// An agent's colour (saved at once): the shared picker with its words from the catalog. Its face, chips, mentions and
// chart series follow it.
import { t } from "@zorel/i18n"
import { agentHue, ColorPick, hueKey, type ColorPickLabels } from "@zorel/ui"
import { Setting } from "./setting"

const colorLabels = (): ColorPickLabels => ({
  group: t("agent.color"),
  hues: {
    lavender: t("colorPick.hues.lavender"), aqua: t("colorPick.hues.aqua"), rose: t("colorPick.hues.rose"), lime: t("colorPick.hues.lime"),
    orchid: t("colorPick.hues.orchid"), coral: t("colorPick.hues.coral"), sky: t("colorPick.hues.sky"), iris: t("colorPick.hues.iris"),
    gold: t("colorPick.hues.gold"), sage: t("colorPick.hues.sage"), sand: t("colorPick.hues.sand"), slate: t("colorPick.hues.slate")
  },
  custom: t("colorPick.custom"),
  customNamed: (hex) => t("colorPick.customNamed", { hex }),
  hue: t("colorPick.hue"),
  hex: t("colorPick.hex"),
  hexInvalid: t("colorPick.hexInvalid"),
  fitted: (hex) => t("colorPick.fitted", { hex }),
  use: t("colorPick.use")
})

export function ColorField({ color, position, onPick }: { color: string | null | undefined; position: number; onPick: (key: string) => void }) {
  return (
    <Setting className="min-w-0 grow basis-70 p-0 [&_.zr-colorpick]:min-w-0 [&_.zr-colorpick]:flex-nowrap [&_.zr-colorpick]:items-end [&_.zr-colorpick-group]:min-w-0">
      <Setting.Text>
        <Setting.Title>{t("agent.color")}</Setting.Title>
        <Setting.Hint className="text-balance">{t("agent.colorHint")}</Setting.Hint>
      </Setting.Text>
      <ColorPick value={hueKey(agentHue(color, position))} onChange={onPick} labels={colorLabels()} />
    </Setting>
  )
}
