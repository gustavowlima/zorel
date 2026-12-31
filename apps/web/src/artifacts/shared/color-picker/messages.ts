// The picker's own words for the editors that reuse it without a catalog of their own for them (the sheet and the doc). Each
// editor adds the one label that names its artifact ("In this sheet") and the trigger's name.
import { defineMessages } from "../../../state/messages"
import type { PickerLabels } from "./color-picker"

export const pm = defineMessages({
  en: { custom: "Custom color", hex: "Hex color", invalid: "Use a color like #1a2b3c", mixed: "Mixed colors", palette: "Palette", recent: "Recent", none: "None", shade: "Shade", hue: "Hue" },
  "pt-BR": { custom: "Cor personalizada", hex: "Cor em hexadecimal", invalid: "Use uma cor como #1a2b3c", mixed: "Cores diferentes", palette: "Paleta", recent: "Recentes", none: "Nenhuma", shade: "Tom", hue: "Matiz" }
})

/** The labels of a picker whose trigger is called `color` (the person's language). */
export const labelsFor = (color: string): PickerLabels => ({ color, custom: pm("custom"), hex: pm("hex"), invalid: pm("invalid"), mixed: pm("mixed") })
