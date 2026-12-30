import { t } from "@zorel/i18n"
import type { ColorPickLabels } from "@zorel/ui"

/** The words of the shared colour picker, from the catalog. */
export const colorLabels = (): ColorPickLabels => ({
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
  fitted: (hex) => t("colorPick.fitted", { hex })
})
