// Canvas vs SVG parity (spec 7.3): the canvas drawers and board-core's `toSvg` read the same tables (shape paths, routed
// connector paths, head geometry, weight and dash tokens). A recording context captures every path the canvas strokes or fills
// with its width and dash; every path of the SVG must be among them, same commands, same width, same dash. Any drift fails.
import { type Board, type BoardElement, SpatialIndex, toSvg } from "@zorel/board-core"
import { expect, test } from "vitest"
import { drawScene } from "./draw"
import { resolvePalette } from "./palette"
import { createRouter } from "./routes"

const n = (v: number): string => String(Math.round(v * 100) / 100 + 0)
interface Drawn { d: string; width: number; dash: string }

/** A 2D context that remembers the path it is building and logs it at each fill / stroke, in the format of `pathToSvg`. */
const recorder = () => {
  let d = ""
  const out: Drawn[] = []
  const st: Record<string, unknown> = { lineWidth: 1, measureText: (t: string) => ({ width: t.length * 7 }) }
  let dash: number[] = []
  const api: Record<string, (...a: number[]) => unknown> = {
    beginPath: () => { d = "" }, closePath: () => { d += "Z" },
    moveTo: (x, y) => { d += `M${n(x!)} ${n(y!)}` }, lineTo: (x, y) => { d += `L${n(x!)} ${n(y!)}` },
    quadraticCurveTo: (...a) => { d += `Q${a.map(n).join(" ")}` }, bezierCurveTo: (...a) => { d += `C${a.map(n).join(" ")}` },
    setLineDash: (a) => { dash = a as unknown as number[] },
    fill: () => { out.push({ d, width: -1, dash: "" }) },
    stroke: () => { out.push({ d, width: st.lineWidth as number, dash: dash.map(n).join(" ") }) }
  }
  const ctx = new Proxy(st, { get: (t, k: string) => (k in t ? t[k] : (api[k] ?? (() => {}))), set: (t, k: string, v) => { t[k] = v; return true } }) as unknown as CanvasRenderingContext2D
  return { ctx, out }
}

const el = (id: string, type: BoardElement["type"], x: number, y: number, w: number, h: number, extra: Partial<BoardElement> = {}): BoardElement =>
  ({ id, type, x, y, w, h, rotation: 0, frameId: null, style: { color: "blue" }, text: "", ...extra })
const arrow = (id: string, from: string, to: string, extra: Partial<BoardElement>): BoardElement =>
  el(id, "arrow", 0, 0, 0, 0, { from: { shape: from, side: "right" }, to: { shape: to, side: "left" }, style: { color: "red", strokeWidth: "bold" }, ...extra })

const fixture = (): Board => {
  const kinds = ["rect", "ellipse", "diamond", "triangle", "triangle-down", "hexagon", "pentagon", "parallelogram", "cylinder", "document", "chevron", "speech"] as const
  const shapes = kinds.map((k, i) => el(`s${i}`, "rect", (i % 4) * 300, Math.floor(i / 4) * 200, 120, 80, { shape: k, style: { color: ["blue", "green", "#7c3aed"][i % 3]!, strokeWidth: "regular", ...(i % 3 === 1 ? { strokeStyle: "dashed" as const } : {}), ...(i === 5 ? { corner: "sharp" as const } : {}) } }))
  const more = [
    el("n", "note", 0, 700, 160, 120, { style: { color: "yellow" } }),
    el("f", "frame", 400, 700, 300, 200, { style: { color: "purple", fill: "subtle", strokeWidth: "regular" } }),
    arrow("a1", "s0", "s1", { route: "elbow", endHead: "arrow" }),
    arrow("a2", "s4", "s5", { route: "straight", endHead: "triangle", startHead: "dot", style: { color: "teal", strokeWidth: "thin", strokeStyle: "dotted" } }),
    arrow("a3", "s8", "s9", { route: "curved", endHead: "diamond" }),
    arrow("a4", "s2", "s6", { route: "elbow", endHead: "open", style: { color: "#e5484d", strokeStyle: "dashed" } })
  ]
  return { background: "default", elements: [...shapes, ...more] }
}

test("every path of the SVG export is drawn by the canvas with the same commands, width and dash", () => {
  const board = fixture()
  const index = new SpatialIndex(board)
  const { ctx, out } = recorder()
  drawScene(ctx, board, index.query({ x: -1000, y: -1000, w: 4000, h: 4000 }), { zoom: 1, panX: 0, panY: 0 }, { w: 2000, h: 1600 }, 1, resolvePalette(document.documentElement), undefined, createRouter())
  const paths = [...toSvg(board).matchAll(/<path d="([^"]+)"([^>]*)\/>/g)]
  expect(paths.length).toBeGreaterThan(20)
  const missing: string[] = []
  for (const [, d, attrs] of paths) {
    const width = Number(/stroke-width="([\d.]+)"/.exec(attrs!)?.[1] ?? -1)
    const dash = (/stroke-dasharray="([^"]+)"/.exec(attrs!)?.[1] ?? "")
    const filled = !attrs!.includes('fill="none"')
    const hit = out.some((o) => o.d === d! && (width < 0 ? o.width < 0 || !attrs!.includes("stroke=") : o.width === width && o.dash === dash))
    // A path that is only filled (a hollow head, a no-outline note) must have been filled; one with a stroke must have been stroked as in the SVG.
    if (!hit && (width >= 0 || filled)) missing.push(`${d!.slice(0, 60)} w=${width} dash=${dash}`)
  }
  expect(missing).toEqual([])
})
