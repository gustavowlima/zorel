// The Canvas 2D renderer (spec 044 Appendix A): two stacked canvases, a scene layer redrawn when the board or the
// viewport changes (culled by the spatial index) and a thin interactive layer for selection and cursors. Everything is
// drawn at most once per animation frame, however many changes arrive in it.
import type { Board, SpatialIndex } from "@zorel/board-core"
import { drawOverlay, drawScene } from "./draw"
import { type Palette, resolvePalette } from "./palette"
import { ImageStore, type ImageSource } from "./images"
import { emptyOverlay, type FrameStats, type Overlay, type Renderer } from "./renderer"
import { identity, type Viewport, visibleRect } from "./viewport"

const MAX_DPR = 2
const MARGIN = 100 // world units drawn beyond the edge, so a small pan shows no gap before the next frame

export class CanvasRenderer implements Renderer {
  private host: HTMLElement | null = null
  private scene = document.createElement("canvas")
  private top = document.createElement("canvas")
  private board: Board = { background: "default", elements: [] }
  private index: SpatialIndex | null = null
  private viewport: Viewport = identity()
  private overlay: Overlay = emptyOverlay()
  private palette: Palette | null = null
  private size = { w: 0, h: 0 }
  private dpr = 1
  private dirty = { scene: false, top: false }
  private frame = 0
  private last: FrameStats = { lastDrawMs: 0, drawn: 0, total: 0 }
  private readonly images: ImageSource & { destroy(): void }

  /** `images` is injectable so a test can give bitmaps without a server. */
  constructor(images?: ImageSource & { destroy(): void }) {
    this.images = images ?? new ImageStore(() => this.invalidate("scene"))
  }

  mount(host: HTMLElement): void {
    this.host = host
    for (const c of [this.scene, this.top]) {
      c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block"
      host.append(c)
    }
    this.top.style.pointerEvents = "none"
    this.refresh()
  }

  setScene(board: Board, index: SpatialIndex): void { this.board = board; this.index = index; this.invalidate("scene") }
  setViewport(v: Viewport): void { this.viewport = v; this.invalidate("scene") }
  setOverlay(o: Overlay): void { this.overlay = o; this.invalidate("top") }
  stats(): FrameStats { return this.last }

  refresh(): void {
    if (!this.host) return
    this.palette = resolvePalette(this.host)
    this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    const { clientWidth: w, clientHeight: h } = this.host
    this.size = { w, h }
    for (const c of [this.scene, this.top]) { c.width = Math.max(1, Math.round(w * this.dpr)); c.height = Math.max(1, Math.round(h * this.dpr)) }
    this.invalidate("scene")
  }

  destroy(): void {
    cancelAnimationFrame(this.frame)
    this.images.destroy()
    this.scene.remove()
    this.top.remove()
    this.host = null
  }

  private invalidate(layer: "scene" | "top"): void {
    this.dirty[layer] = true
    if (layer === "scene") this.dirty.top = true // the overlay follows the viewport
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint() })
  }

  private paint(): void {
    const p = this.palette
    if (!p || !this.host) return
    if (this.dirty.scene && this.index) {
      const ctx = this.scene.getContext("2d")
      if (ctx) {
        const t0 = performance.now()
        const v = this.viewport
        const area = visibleRect(v, this.size.w, this.size.h)
        const ids = this.index.query({ x: area.x - MARGIN, y: area.y - MARGIN, w: area.w + MARGIN * 2, h: area.h + MARGIN * 2 })
        const { drawn } = drawScene(ctx, this.board, ids, v, this.size, this.dpr, p, this.images)
        this.last = { lastDrawMs: performance.now() - t0, drawn, total: this.board.elements.length }
      }
    }
    if (this.dirty.top) {
      const ctx = this.top.getContext("2d")
      if (ctx) drawOverlay(ctx, this.board, this.overlay, this.viewport, this.size, this.dpr, p)
    }
    this.dirty = { scene: false, top: false }
  }
}
