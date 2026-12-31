// A cell's style as the attributes the grid puts on it. A palette colour is its id (CELL_LOOK below maps each to a design token); a
// custom "#rrggbb" is `data-tc="custom"` plus the one variable `customColors` gives (the only colour ever written inline, and
// only the validated hex). No font is ever written inline.
import { parseStyle, EDGES } from "@zorel/sheet-core"
import type { CSSProperties } from "react"

export type CellAttrs = Record<string, string | undefined>

const FLAGS = ["b", "i", "u", "x", "wr"] as const
const EDGE_ATTR = { t: "data-bt", r: "data-br", b: "data-bb", l: "data-bl" } as const

const CUSTOM = "custom"
const attrOf = (color: string | undefined) => (color?.startsWith("#") ? CUSTOM : color)

/** The variables a cell with a custom text or fill colour carries (undefined for none). */
export function customColors(id: string | undefined): CSSProperties | undefined {
  if (id === undefined) return undefined
  const s = parseStyle(id)
  const tc = s.tc?.startsWith("#") ? s.tc : undefined, fc = s.fc?.startsWith("#") ? s.fc : undefined
  return tc || fc ? ({ ...(tc && { "--sheet-tc": tc }), ...(fc && { "--sheet-fill": fc }) } as CSSProperties) : undefined
}

/** The data attributes of a style id; none for no style. */
export function cellAttrs(id: string | undefined): CellAttrs | undefined {
  if (id === undefined) return undefined
  const s = parseStyle(id)
  const out: CellAttrs = { "data-al": s.al, "data-va": s.va, "data-tc": attrOf(s.tc), "data-fc": attrOf(s.fc) }
  for (const flag of FLAGS) if (s[flag]) out[`data-${flag}`] = ""
  for (const edge of EDGES) if (s.bd?.includes(edge)) out[EDGE_ATTR[edge]] = ""
  return out
}

/** What a cell looks like, keyed on the attributes `cellAttrs` sets (flags, alignment, palette colours, borders) and on `data-edge`
 *  (the line after a frozen column) or its row's (the line under a frozen row). A palette id maps to its token here and nowhere else.
 *  The background is not here: it depends on three things at once (see `cellBackground`). */
export const CELL_LOOK = [
  "absolute inset-y-0 box-border flex items-center overflow-hidden border-r border-b border-border/60 px-2 text-small text-ellipsis whitespace-nowrap select-none",
  "data-[edge]:border-r-border-strong group-data-[edge]/row:border-b-border-strong",
  "data-[b]:font-semibold data-[i]:italic data-[u]:underline data-[x]:line-through data-[u]:data-[x]:[text-decoration-line:underline_line-through]",
  "data-[va]:py-1 data-[va=top]:items-start data-[va=bottom]:items-end",
  "data-[wr]:leading-[1.15] data-[wr]:whitespace-normal data-[wr]:wrap-anywhere",
  "data-[tc=gray]:text-(--palette-c-gray) data-[tc=red]:text-(--palette-c-red) data-[tc=orange]:text-(--palette-c-orange) data-[tc=yellow]:text-(--palette-c-yellow) data-[tc=green]:text-(--palette-c-green)",
  "data-[tc=teal]:text-(--palette-c-teal) data-[tc=blue]:text-(--palette-c-blue) data-[tc=purple]:text-(--palette-c-purple) data-[tc=pink]:text-(--palette-c-pink) data-[tc=custom]:text-(--sheet-tc)",
  "data-[fc=gray]:[--sheet-fill:var(--palette-c-gray)] data-[fc=red]:[--sheet-fill:var(--palette-c-red)] data-[fc=orange]:[--sheet-fill:var(--palette-c-orange)] data-[fc=yellow]:[--sheet-fill:var(--palette-c-yellow)] data-[fc=green]:[--sheet-fill:var(--palette-c-green)]",
  "data-[fc=teal]:[--sheet-fill:var(--palette-c-teal)] data-[fc=blue]:[--sheet-fill:var(--palette-c-blue)] data-[fc=purple]:[--sheet-fill:var(--palette-c-purple)] data-[fc=pink]:[--sheet-fill:var(--palette-c-pink)]",
  // Borders: one inset line per edge, composed from the variables the data attributes set.
  "[box-shadow:var(--sheet-bt,0_0_transparent),var(--sheet-br,0_0_transparent),var(--sheet-bb,0_0_transparent),var(--sheet-bl,0_0_transparent)]",
  "data-[bt]:[--sheet-bt:inset_0_1px_0_0_var(--color-text-muted)] data-[br]:[--sheet-br:inset_-1px_0_0_0_var(--color-text-muted)] data-[bb]:[--sheet-bb:inset_0_-1px_0_0_var(--color-text-muted)] data-[bl]:[--sheet-bl:inset_1px_0_0_0_var(--color-text-muted)]"
].join(" ")

/** Alignment by the style's `al`; a number with none sits at the end. */
const ALIGN: Readonly<Record<string, string>> = {
  left: "justify-start text-left",
  center: "justify-center text-center",
  right: "justify-end text-right",
  number: "justify-end tabular-nums",
  error: "text-danger"
}

/** The alignment (and the error colour, unless the style sets a text colour) of one cell. */
export function cellAlign(kind: string | undefined, attrs: CellAttrs | undefined): string | undefined {
  const al = attrs?.["data-al"]
  const base = al && Object.hasOwn(ALIGN, al) ? ALIGN[al] : kind === "number" ? ALIGN.number : undefined
  return kind === "error" && !attrs?.["data-tc"] ? [base, ALIGN.error].filter(Boolean).join(" ") : base
}

const FILL = "bg-[color-mix(in_srgb,var(--sheet-fill)_30%,var(--color-bg-canvas))]"

/** The value of a dropdown cell: a pill that takes the fill the cell would have, and its own text colour unless the style sets one. */
export const PILL_LOOK = "flex h-5.5 max-h-full w-full min-w-0 items-center rounded-full bg-[color-mix(in_srgb,var(--sheet-fill,var(--palette-c-gray))_30%,var(--color-bg-canvas))] pl-2.5 whitespace-nowrap"
export const PILL_TEXT = "text-[color-mix(in_srgb,var(--sheet-fill,var(--palette-c-gray))_45%,var(--color-text))]"

const FIND: Readonly<Record<string, string>> = { hit: "bg-accent-soft", current: "bg-accent text-fg" }

/** One background wins: a fill colour, else the find tint, else (in a frozen pane, which must hide what scrolls under it) the canvas. */
export function cellBackground(attrs: CellAttrs | undefined, find: string | undefined, frozen: boolean): string | undefined {
  return [attrs?.["data-fc"] && FILL, find && FIND[find], frozen && "bg-canvas"].find(Boolean) || undefined
}
