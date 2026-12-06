// Scene model of a board (spec 044 Appendix A). A board is a flat array of elements in ascending z order; nothing here
// knows the DOM, React, Yjs or storage.

export type ElementType = "note" | "text" | "rect" | "ellipse" | "diamond" | "arrow" | "freehand" | "frame" | "image"
export type Side = "top" | "right" | "bottom" | "left" | "auto"
export type Point = { x: number; y: number }
/** An arrow end: glued to an element side, or free at a point. */
export type ArrowEnd = { shape: string; side: Side } | Point

/** Style is tokens, never free colours: `color` is a key of `COLORS`. */
export type ElementStyle = { color: string }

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
}

export interface Board {
  background: string
  /** Ascending z order. */
  elements: BoardElement[]
}

export type Rect = { x: number; y: number; w: number; h: number }

/** Color tokens an element may use; the values only serve the SVG export (the renderer maps tokens to CSS). */
export const COLORS: Readonly<Record<string, string>> = {
  default: "#FFFFFF",
  yellow: "#FDE68A",
  blue: "#BFDBFE",
  green: "#BBF7D0",
  pink: "#FBCFE8",
  orange: "#FED7AA",
  purple: "#DDD6FE",
  gray: "#E5E7EB"
}

export const emptyBoard = (): Board => ({ background: "default", elements: [] })
