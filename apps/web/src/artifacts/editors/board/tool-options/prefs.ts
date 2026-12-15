// What a creation tool makes next: the person's choices in the tool-options bar (shape kind, colour, size, route...), kept per
// tool in this computer's local store. One table of defaults and one of "which element type belongs to which tool"; no chains.
import { applyStyle, type BoardElement, NEW_STYLE, type StylePatch } from "@zorel/board-core"
import { readJson, write, type Store } from "../../../../platform/local-store"
import { type ElementProps, propsOn, PROP_KEYS } from "../edit-ops"

export type PrefTool = "shape" | "note" | "text" | "arrow" | "freehand"
export type Prefs = Readonly<Record<PrefTool, Readonly<Record<string, unknown>>>>

export const DEFAULT_PREFS: Prefs = {
  shape: { shape: "rect", color: "blue" },
  note: { color: "yellow", noteSize: "card", showAuthor: true },
  text: { color: "default", fontSize: "m", textAlign: "left" },
  arrow: { color: "default", route: "elbow", endHead: "arrow" },
  freehand: { color: "default", strokeWidth: "regular" }
}

/** The tool whose options an element type gets when created. A frame, an image have none. */
export const PREF_TOOL_OF_TYPE: Readonly<Partial<Record<BoardElement["type"], PrefTool>>> = { note: "note", text: "text", rect: "shape", ellipse: "shape", diamond: "shape", arrow: "arrow", freehand: "freehand" }

/** The element types a tool's options describe (what its controls offer). */
export const TYPE_OF_PREF_TOOL: Readonly<Record<PrefTool, BoardElement["type"]>> = { shape: "rect", note: "note", text: "text", arrow: "arrow", freehand: "freehand" }

export const PREFS_KEY = "zorel.board.toolOptions.v1"

export const loadPrefs = (from?: Store): Prefs => {
  const saved = readJson<Record<string, unknown>>(PREFS_KEY, {}, from)
  const tools = Object.keys(DEFAULT_PREFS) as PrefTool[]
  return Object.fromEntries(tools.map((t) => { const mine = saved?.[t]; return [t, { ...DEFAULT_PREFS[t], ...(mine && typeof mine === "object" ? (mine as object) : {}) }] })) as Prefs
}

export const savePrefs = (prefs: Prefs, to?: Store): void => write(PREFS_KEY, JSON.stringify(prefs), to)

/** The prefs with `patch` merged into one tool's; an `undefined` value clears the choice back to the default. */
export const patchPrefs = (prefs: Prefs, tool: PrefTool, patch: Readonly<Record<string, unknown>>): Prefs => {
  const next: Record<string, unknown> = { ...prefs[tool], ...patch }
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete next[k]
  return { ...prefs, [tool]: next }
}

const split = (choices: Readonly<Record<string, unknown>>): { style: StylePatch; props: ElementProps } => {
  const style: Record<string, unknown> = {}, props: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(choices)) (PROP_KEYS.includes(k as never) ? props : style)[k] = v
  return { style: style as StylePatch, props: props as ElementProps }
}

/** A freshly created element with the type's new-element style and the person's options for that tool. The shape kind applies only when asked (the shape tool). */
export const styledElement = (el: BoardElement, prefs: Prefs, withShape = false, author?: string): BoardElement => {
  const tool = PREF_TOOL_OF_TYPE[el.type]
  const base = applyStyle(el, NEW_STYLE[el.type] ?? {})
  if (!tool) return base
  const { showAuthor, ...choices } = prefs[tool]
  const { style, props } = split(choices)
  if (!withShape) delete props.shape
  const made = propsOn(applyStyle(base, style), props)
  // A new note carries the person's name unless they chose to hide the author (`showAuthor` is a preference, not an element field).
  return el.type === "note" && showAuthor !== false && author ? { ...made, author } : made
}
