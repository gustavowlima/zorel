// Icons of the connector menus: the three routes, and each arrow head drawn on the end of a line (start heads are the mirror image),
// so a menu row shows what the connector will look like.
import type { ZIcon } from "@zorel/icons"
import { createElement } from "react"
import { stroke } from "./tool-icons"

const p = (key: string, d: string, extra: Record<string, unknown> = {}) => createElement("path", { key, d, ...extra })
const head = "M16.5 1.5 20 4.5 16.5 7.5"

/** The route of a connector: straight, elbow (steps) or curved, each ending in an arrow. */
export const ROUTE_ICONS: Readonly<Record<string, ZIcon>> = {
  straight: stroke(p("l", "M4 20 20 4"), p("h", "M11.5 4H20v8.5")),
  elbow: stroke(p("l", "M4 20h6a3 3 0 0 0 3-3V8a3 3 0 0 1 3-3h4"), p("h", head)),
  curved: stroke(p("l", "M4 20c9 0 3-15 16-15"), p("h", head))
}

const FILLED = { fill: "currentColor" }
/** Head shapes on the right end of a line; the line runs to the head. */
const HEADS: Readonly<Record<string, ReturnType<typeof p>[]>> = {
  none: [p("l", "M3 12h18")],
  open: [p("l", "M3 12h18"), p("h", "M15 6.5 20.5 12 15 17.5")],
  arrow: [p("l", "M3 12h12"), p("h", "M13.5 7 21 12l-7.5 5z", FILLED)],
  triangle: [p("l", "M3 12h10"), p("h", "M13 7l8 5-8 5z")],
  dot: [p("l", "M3 12h12"), createElement("circle", { key: "h", cx: 18, cy: 12, r: 3 })],
  diamond: [p("l", "M3 12h9"), p("h", "M12 12l4.5-4.5L21 12l-4.5 4.5z")],
  bar: [p("l", "M3 12h18"), p("h", "M20 6.5v11")]
}

const cache = new Map<string, ZIcon>()
/** The icon of a head; `end` false mirrors it for the start of the line. */
export const headIcon = (kind: string, end: boolean): ZIcon => {
  const key = `${kind}:${end}`
  const hit = cache.get(key)
  if (hit) return hit
  const parts = HEADS[kind] ?? HEADS.none!
  const icon = stroke(end ? createElement("g", { key: "g" }, ...parts) : createElement("g", { key: "g", transform: "translate(24 0) scale(-1 1)" }, ...parts))
  cache.set(key, icon)
  return icon
}
