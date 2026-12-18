// What a control reads and writes. The selection bar and the tool-options bar share the same control components; each gives them
// a host: the bar over the selection reads the common value of the selected elements and edits them as one undo step, the
// options bar reads and writes what the next element of a tool gets.
import { ARROW_DEFAULTS, type BoardElement, type ElementType, resolveStyle, shapeKindOf, STYLE_DEFAULTS, type StylePatch } from "@zorel/board-core"
import { type ElementProps, PROP_KEYS } from "../edit-ops"
import { MIXED } from "../../../shared/color-picker"

export { MIXED }

export interface ControlHost {
  /** The element type the controls describe, or "mixed" for a selection of several types. */
  readonly type: ElementType | "mixed"
  /** The value of a field (style field or prop), or `MIXED` when the elements differ. */
  get(field: string): unknown
  set(patch: StylePatch & ElementProps): void
  /** Colours in use in the artifact (derived from its content). */
  readonly used: readonly string[]
  /** Selection only: join or dissolve a group, and align or distribute. */
  readonly group?: { on: boolean; toggle(): void }
  readonly arrange?: (layout: string) => void
  /** Selection only: show or hide the author line of the selected notes (and remember the choice for the next notes). */
  readonly toggleAuthor?: () => void
  /** One selected element, and the person may comment: puts a comment on it. */
  readonly comment?: () => void
  /** Selection of embeds only: open the source, copy its link, ask it again, remove the embed (it keeps nothing of the source). */
  readonly embed?: { open(): void; copyLink(): void; refresh(): void; unlink(): void }
}

/** Prop -> how to read it from an element (absent means the default). */
const PROP_READ: Readonly<Record<string, (el: BoardElement) => unknown>> = {
  shape: (el) => shapeKindOf(el),
  route: (el) => el.route ?? ARROW_DEFAULTS.route,
  startHead: (el) => el.startHead ?? ARROW_DEFAULTS.startHead,
  endHead: (el) => el.endHead ?? ARROW_DEFAULTS.endHead,
  noteSize: (el) => el.noteSize ?? "card",
  author: (el) => !!el.author,
  locked: (el) => el.locked ?? "none"
}
/** Prop -> its default for a tool's options. */
const PROP_DEFAULT: Readonly<Record<string, unknown>> = { shape: "rect", noteSize: "card", locked: "none", ...ARROW_DEFAULTS }

export const readValue = (el: BoardElement, field: string): unknown => (PROP_READ[field] ? PROP_READ[field]!(el) : (resolveStyle(el) as unknown as Record<string, unknown>)[field])

/** The value every element shares, or MIXED. */
export const commonValue = (els: readonly BoardElement[], field: string): unknown => {
  const first = els[0] && readValue(els[0], field)
  return els.every((e) => readValue(e, field) === first) ? first : MIXED
}

export const defaultOf = (type: ElementType, field: string): unknown => (PROP_KEYS.includes(field as never) ? PROP_DEFAULT[field] : (STYLE_DEFAULTS[type] as unknown as Record<string, unknown>)[field])
