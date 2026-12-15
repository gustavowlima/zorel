// Applying a style change to an element: one function for the toolbar, the paste-style action and the agent ops, so "which fields
// does a note honour" is answered once (`STYLE_SUPPORT`). Values equal to the type's default are dropped (the stored form omits them).
import { STYLE_DEFAULTS, STYLE_SUPPORT } from "./defaults.ts"
import type { BoardElement, ElementStyle } from "./types.ts"

/** A change of style fields; `undefined` clears a field back to its default. Also what "copy style" keeps in memory. */
export type StylePatch = { [K in keyof ElementStyle]?: ElementStyle[K] | undefined }

/** The patch keys this element type does not honour. */
export const unsupportedBy = (type: BoardElement["type"], patch: StylePatch): string[] =>
  Object.keys(patch).filter((k) => (patch as Record<string, unknown>)[k] !== undefined && !STYLE_SUPPORT[type].includes(k as keyof ElementStyle))

/** The element with the patch applied; fields it does not honour are skipped. */
export const applyStyle = (el: BoardElement, patch: StylePatch): BoardElement => {
  const style = { ...el.style } as unknown as Record<string, unknown>
  const defaults = STYLE_DEFAULTS[el.type] as unknown as Record<string, unknown>
  for (const [k, v] of Object.entries(patch)) {
    if (!STYLE_SUPPORT[el.type].includes(k as keyof ElementStyle)) continue
    if (k === "color") { if (v !== undefined) style.color = v }
    else if (v === undefined || v === defaults[k]) delete style[k]
    else style[k] = v
  }
  return { ...el, style: style as unknown as ElementStyle }
}
