// The board's colours for the shared picker: the 14 palette ids (stored as ids), a row of light tints of them (stored as custom
// hex, which the model accepts), names in the person's language, and the colour each value is drawn with on the dark canvas.
import { COLOR_IDS, type ElementType, SWATCHES } from "@zorel/board-core"
import { MIXED, NONE, tintOf } from "../../../shared/color-picker"
import { m } from "../messages"
import { resolvePalette } from "../palette"

/** The light tint of each palette id, a custom hex: the second row of the picker. */
export const TINTS: ReadonlyArray<readonly [id: string, hex: string]> = COLOR_IDS.map((id) => [id, tintOf(SWATCHES[id]!.edge)] as const)
const TINT_ID = new Map(TINTS.map(([id, hex]) => [hex, id]))

/** Rows of the palette; `none` adds the "no fill" swatch at the end of the first, `auto` the "automatic text colour" one at its start. */
export const paletteRows = (none: boolean, auto = false): string[][] => [[...(auto ? ["auto"] : []), ...COLOR_IDS, ...(none ? [NONE] : [])], TINTS.map(([, hex]) => hex)]

type Role = "fill" | "line"
/** Types whose colour is a line or a text colour, drawn as such (a default arrow is light on the dark canvas). */
const LINE_TYPES: ReadonlySet<ElementType | "mixed"> = new Set(["arrow", "freehand", "text"])
export const roleOf = (type: ElementType | "mixed"): Role => (LINE_TYPES.has(type) ? "line" : "fill")

let palette: ReturnType<typeof resolvePalette> | null = null
/** The colour a value is drawn with in a swatch. */
export const cssOf = (role: Role) => (value: string): string => {
  if (value === NONE || value === MIXED) return "transparent"
  palette ??= resolvePalette(document.documentElement)
  return role === "line" ? palette.stroke(value) : palette.fill(value)
}

export const nameOf = (value: string): string => {
  if (value === NONE) return m("noFill")
  if (value === MIXED) return m("pickerMixed")
  const tint = TINT_ID.get(value)
  if (tint) return m("tint", { name: m(`color:${tint}` as "color:yellow") })
  return value.startsWith("#") ? value : m(`color:${value}` as "color:yellow")
}
