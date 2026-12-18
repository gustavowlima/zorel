// A menu icon for each shape kind, drawn from the same path table as the canvas (`SHAPES`), so the icon is the shape.
import { pathToSvg, SHAPES, type ShapeKind } from "@zorel/board-core"
import type { ZIcon } from "@zorel/icons"
import { createElement } from "react"

const cache = new Map<ShapeKind, ZIcon>()

/** The icon component of a shape kind (a stroke icon like the others, 16 px by default). */
export const shapeIcon = (kind: ShapeKind): ZIcon => {
  const hit = cache.get(kind)
  if (hit) return hit
  const d = pathToSvg(SHAPES[kind].path(17, 17, 3.5), 3.5, 3.5)
  const icon = (({ size = 16, strokeWidth = 1.6, className }: { size?: number | string; strokeWidth?: number | string; className?: string }) =>
    createElement("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth, strokeLinecap: "round", strokeLinejoin: "round", className, "aria-hidden": true }, createElement("path", { d }))) as unknown as ZIcon
  cache.set(kind, icon)
  return icon
}
