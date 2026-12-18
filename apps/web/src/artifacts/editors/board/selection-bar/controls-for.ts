// Which controls the bar over a selection shows: one table, element family -> groups of controls (groups are separated by a
// hairline). A selection of several families shows what every one of them has, then align and group. Pure.
import { type Board, type BoardElement, isLocked, shapeKindOf } from "@zorel/board-core"
import type { ControlId } from "../controls/controls"

export type Family = "note" | "shape" | "text" | "frame" | "arrow" | "freehand" | "image" | "embed"
type Groups = ReadonlyArray<readonly ControlId[]>

/** Element type -> family (the three shape types share one set of controls). */
const FAMILY: Readonly<Record<BoardElement["type"], Family>> = { note: "note", text: "text", rect: "shape", ellipse: "shape", diamond: "shape", frame: "frame", arrow: "arrow", freehand: "freehand", image: "image", embed: "embed" }

/** The text controls of a note, a shape and free text: family, colour, weight, size, align. */
const TEXT_BAR: readonly ControlId[] = ["font", "textColor", "textWeight", "textSize", "align"]

export const BAR_CONTROLS: Readonly<Record<Family, Groups>> = {
  note: [["color", "noteSize"], [...TEXT_BAR, "author"], ["lock"]],
  shape: [["shape", "color", "line"], TEXT_BAR, ["lock"]],
  text: [TEXT_BAR],
  frame: [["color", "fill"], ["font", "textColor", "textWeight", "textSize"], ["lockMode"]],
  arrow: [["route", "startHead", "endHead"], ["color", "line", "fill"], ["font", "textColor", "textWeight", "textSize"]],
  freehand: [["color", "weight"]],
  image: [["lock"]],
  embed: [["openSource", "copyEmbedLink", "refreshEmbed", "unlink"], ["lock"]]
}

/** What a selection with several elements adds: align / distribute, group. */
const MANY: Groups = [["arrange", "group"]]

export const familyOf = (els: readonly BoardElement[]): Family | "mixed" => {
  const families = new Set(els.map((e) => FAMILY[e.type]))
  return families.size === 1 ? [...families][0]! : "mixed"
}

/** The controls for a selection, in groups; empty when nothing is selected. Locked elements can only be unlocked. */
export const controlsFor = (els: readonly BoardElement[], board: Pick<Board, "elements"> = { elements: els as BoardElement[] }): ControlId[][] => {
  if (!els.length) return []
  if (els.every((e) => isLocked(e, board))) return [[familyOf(els) === "frame" ? "lockMode" : "lock"]]
  const tables = [...new Set(els.map((e) => FAMILY[e.type]))].map((f) => BAR_CONTROLS[f])
  const common = (id: ControlId) => tables.every((groups) => groups.some((g) => g.includes(id)))
  const groups = tables[0]!.map((g) => g.filter(common)).filter((g) => g.length)
  return [...groups, ...(els.length > 1 ? MANY : [])].map((g) => [...g])
}
