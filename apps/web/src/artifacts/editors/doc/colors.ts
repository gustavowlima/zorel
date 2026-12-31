// The doc's colours for the shared picker (text colour and highlight). A colour in the document is a "#rrggbb" in the textStyle
// mark (doc-core keeps it as `color` / `background-color` in the Markdown span); the palette is the board's, stored as hex: its
// mid tones, then a row of light tints, and "none" to clear.
import type { Node } from "@tiptap/pm/model"
import { COLOR_IDS, SWATCHES } from "@zorel/board-core"
import { NONE, tintOf } from "../../shared/color-picker"
import { m } from "./messages"

export type ColorMark = "color" | "backgroundColor"

const IDS = COLOR_IDS.filter((id) => !["default", "ink", "white"].includes(id))
const TONES: ReadonlyArray<readonly [id: string, hex: string]> = IDS.map((id) => [id, SWATCHES[id]!.edge.toLowerCase()] as const)
const TINTS: ReadonlyArray<readonly [id: string, hex: string]> = TONES.map(([id, hex]) => [id, tintOf(hex)] as const)
const NAME_OF = new Map(TONES.map(([id, hex]) => [hex, id]))
const TINT_NAME_OF = new Map(TINTS.map(([id, hex]) => [hex, id]))

/** Rows of the palette: "none" then the tones, and the light tints. */
export const PALETTE_ROWS: string[][] = [[NONE, ...TONES.map(([, hex]) => hex)], TINTS.map(([, hex]) => hex)]

export const cssOf = (value: string): string => (value === NONE ? "transparent" : value)

export const nameOf = (value: string): string => {
  if (value === NONE) return m("noColor")
  const tone = NAME_OF.get(value)
  if (tone) return m(`color:${tone}` as "color:gray")
  const tint = TINT_NAME_OF.get(value)
  return tint ? m("tint", { name: m(`color:${tint}` as "color:gray") }) : value
}

/** The colours present in the document, of the text and of the highlight (canonical hex), the most used first, then by first appearance. */
export function usedColors(doc: Node): string[] {
  const count = new Map<string, number>()
  doc.descendants((node) => {
    for (const mark of node.marks) {
      if (mark.type.name !== "textStyle") continue
      for (const c of [mark.attrs.color, mark.attrs.backgroundColor]) if (typeof c === "string" && c) count.set(c, (count.get(c) ?? 0) + 1)
    }
  })
  return [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c)
}
