// Scene model of a board (spec 044 Appendix A + board addendum). A board is a flat array of elements in ascending z order;
// nothing here knows the DOM, React, Yjs or storage.
import type { ArtifactRef } from "@zorel/contracts/refs"
import type { Corner, FillMode, FontFamily, FontSize, FontWeight, Head, LockMode, NoteSize, Route, ShapeKind, StrokeStyle, StrokeWidth, TextAlign } from "./enums.ts"

export * from "./enums.ts"
export { COLORS } from "./palette.ts"

export type ElementType = "note" | "text" | "rect" | "ellipse" | "diamond" | "arrow" | "freehand" | "frame" | "image" | "embed"
export type Side = "top" | "right" | "bottom" | "left" | "auto"
export type Point = { x: number; y: number }
/** An arrow end: glued to an element side, or free at a point. */
export type ArrowEnd = { shape: string; side: Side } | Point

/**
 * Style is tokens, never free colours: `color` is a key of `COLORS`. Every other field is optional and means "the type's
 * default" when absent (`defaults.ts`); a value equal to the default is never stored.
 */
export interface ElementStyle {
  color: string
  /** Outline colour id, or "auto" (the swatch edge of `color`). */
  stroke?: string
  strokeWidth?: StrokeWidth
  strokeStyle?: StrokeStyle
  fill?: FillMode
  corner?: Corner
  fontSize?: FontSize
  textAlign?: TextAlign
  /** Text family (absent = sans). */
  font?: FontFamily
  /** Text weight (absent = the type's own; a v1 file's `bold: true` reads as `bold`). */
  weight?: FontWeight
  /** Text colour: a palette id or "#rrggbb", or "auto" (the ink of the fill). */
  textColor?: string
  /** Exact text size in px, 8..200; wins over `fontSize` and turns off shrink-to-fit. */
  fontPx?: number
}

export interface BoardElement {
  id: string
  type: ElementType
  x: number
  y: number
  w: number
  h: number
  rotation: number
  frameId: string | null
  style: ElementStyle
  text: string
  /** Arrows only. No connector geometry is stored; it is derived from the ends. */
  from?: ArrowEnd
  to?: ArrowEnd
  /** Freehand only: flat [x0, y0, x1, y1, ...] relative to (x, y). */
  points?: number[]
  /** Images only: the image artifact, never bytes. */
  artifactId?: string
  /** Embeds only: an address of another artifact (or a part of it), never its content. The source decides who sees it. */
  ref?: ArtifactRef
  /** Rect elements only: which shape the box draws (absent = the type's own shape). */
  shape?: ShapeKind
  /** Arrows only (absent = straight, none, open, 0.5, 0.5). */
  route?: Route
  startHead?: Head
  endHead?: Head
  /** Elbow: where the middle segment sits between the two stubs, 0..1. */
  bend?: number
  /**
   * Elbow only, optional: a manual route, the interior corners of the path as a flat [x0, y0, x1, y1, ...] in world units, rounded
   * to 0.01. Absent = the automatic route. Moving an end or choosing "reset route" removes it. Stays in zorel-board v1 (an optional field).
   */
  via?: number[]
  /** Label position along the path, 0..1 (absent: the middle of the longest segment of an elbow, else the middle). */
  labelAt?: number
  locked?: LockMode
  groupId?: string
  /** Reserved (member id of the creator); not built yet. */
  author?: string
  noteSize?: NoteSize
}

export interface Board {
  background: string
  /** Ascending z order. */
  elements: BoardElement[]
}

export type Rect = { x: number; y: number; w: number; h: number }
export type Vec = Point

export const emptyBoard = (): Board => ({ background: "default", elements: [] })
