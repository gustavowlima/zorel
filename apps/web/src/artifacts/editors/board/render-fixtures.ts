// Boards and a recording 2D context shared by the render checks (render-budget.test.ts) and the timing budgets (render-budget.perf.test.ts).
import type { Board } from "@zorel/board-core"

export const ctx = (): CanvasRenderingContext2D => {
  const noop = () => {}
  const state: Record<string, unknown> = { measureText: (t: string) => ({ width: t.length * 7 }) }
  return new Proxy(state, { get: (t, k: string) => (k in t ? t[k] : noop), set: (t, k: string, v) => { t[k] = v; return true } }) as unknown as CanvasRenderingContext2D
}

export const synthetic = (n: number): Board => {
  let i = 0
  const next = () => `e${++i}`
  const cols = Math.ceil(Math.sqrt(n))
  const elements = Array.from({ length: n }, (_, k) => ({
    id: next(), type: (k % 5 === 0 ? "rect" : "note") as "rect" | "note", x: (k % cols) * 190, y: Math.floor(k / cols) * 150, w: 160, h: 120,
    rotation: 0, frameId: null, style: { color: "yellow" }, text: `Sticky number ${k} with a few words to wrap`
  }))
  return { background: "default", elements }
}

/** A mixed board: 70 % boxes (notes, every shape kind, dashed and subtle styles, long text), 30 % elbow connectors with heads and labels between grid neighbours. */
export const mixed = (n: number): Board => {
  const kinds = ["rect", "ellipse", "diamond", "triangle", "hexagon", "pentagon", "parallelogram", "cylinder", "document", "chevron", "speech", "triangle-down"] as const
  const boxes = Math.round(n * 0.7)
  const cols = Math.ceil(Math.sqrt(boxes))
  const els: Board["elements"] = Array.from({ length: boxes }, (_, k) => {
    const base = { id: `b${k}`, x: (k % cols) * 230, y: Math.floor(k / cols) * 170, w: 160, h: 110, rotation: 0, frameId: null, text: `Step ${k} with a longer label that wraps over lines` }
    if (k % 3 === 0) return { ...base, type: "note" as const, style: { color: ["yellow", "pink", "teal", "#7c3aed"][k % 4]!, weight: k % 6 === 0 ? "bold" as const : "medium" as const } }
    const style = { color: ["blue", "green", "orange", "purple", "gray"][k % 5]!, ...(k % 4 === 1 ? { strokeStyle: "dashed" as const, fill: "subtle" as const } : {}), ...(k % 5 === 2 ? { fontSize: "l" as const } : {}) }
    return { ...base, type: "rect" as const, shape: kinds[k % kinds.length]!, style }
  })
  for (let k = 0; els.length < n && k < boxes - 1; k++) {
    const to = k % cols === cols - 1 ? Math.min(boxes - 1, k + cols) : k + 1
    els.push({ id: `a${k}`, type: "arrow", x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: k % 7 === 0 ? "red" : "default", ...(k % 5 === 0 ? { strokeStyle: "dashed" as const } : {}) }, text: k % 4 === 0 ? "label" : "", from: { shape: `b${k}`, side: "auto" }, to: { shape: `b${to}`, side: "auto" }, route: k % 3 === 0 ? "curved" : "elbow", endHead: "arrow" })
  }
  return { background: "default", elements: els }
}
