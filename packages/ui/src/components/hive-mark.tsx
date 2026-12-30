import { useEffect, useRef } from "react"
import { cx } from "../cx"
import { cellsOf, glow, type MarkCell } from "./hive-mark-rules"

/** A design-token colour as the canvas can paint it: the browser resolves var() and color-mix() on a probe element. */
function resolve(host: HTMLElement, expr: string): string {
  const probe = document.createElement("span")
  probe.style.color = expr
  host.appendChild(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

const FRAME_MS = 40 // a slow light: 25 frames a second is enough
const RING_MS = 900

/** The Zorel mark drawn large in small honeycomb cells, with a light that crosses it slowly and follows the pointer.
 * `dim` lowers the light (a password is being typed); raising `ring` sends one wave out from the middle. Still when motion is off. */
export function HiveMark({ dim = false, ring = 0, className }: { dim?: boolean; ring?: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const want = useRef({ dim, ring })
  want.current = { dim, ring }

  useEffect(() => {
    const el = canvas.current
    const c = el?.getContext("2d")
    if (!el || !c) return // no canvas (jsdom): the form works without the panel
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off"
    const scheme = matchMedia("(prefers-color-scheme: light)")
    let colors: string[] = []
    let cells: Array<MarkCell & { path: Path2D }> = []
    let width = 0
    let height = 0
    let pointer = { x: -1e4, y: -1e4 }
    let level = 1
    let rung = want.current.ring
    let rungAt = -1e4
    let last = 0
    let queued = 0

    const draw = (t: number) => {
      c.clearRect(0, 0, width, height)
      level += ((want.current.dim ? 0.45 : 1) - level) * (still ? 1 : 0.12)
      if (rung !== want.current.ring) {
        rung = want.current.ring
        rungAt = t
      }
      const reach = ((t - rungAt) / RING_MS) * Math.hypot(width, height) * 0.6
      for (const cell of cells) {
        c.globalAlpha = glow(cell, { t: still ? 0 : t, level, pointer, ring: t - rungAt < RING_MS && !still ? { x: width / 2, y: height / 2, reach } : undefined })
        c.fillStyle = colors[cell.tone]!
        c.fill(cell.path)
      }
      c.globalAlpha = 1
    }
    const loop = (t: number) => {
      queued = requestAnimationFrame(loop)
      if (!width || t - last < FRAME_MS) return
      last = t
      draw(t)
    }
    const size = () => {
      const rect = el.getBoundingClientRect()
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      width = rect.width
      height = rect.height
      el.width = width * ratio
      el.height = height * ratio
      c.setTransform(ratio, 0, 0, ratio, 0, 0)
      const host = el.parentElement!
      colors = ["var(--color-accent-text)", "var(--color-text)", "var(--color-accent)", "var(--color-accent)"].map((expr) => resolve(host, expr))
      cells = cellsOf(width, height).map((cell) => {
        const path = new Path2D()
        for (const [x, y] of cell.outline) path.lineTo(x, y)
        path.closePath()
        return { ...cell, path }
      })
      draw(last)
    }
    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect()
      pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }
    const watch = new ResizeObserver(size)
    watch.observe(el)
    scheme.addEventListener("change", size)
    if (!still) {
      window.addEventListener("pointermove", onMove)
      queued = requestAnimationFrame(loop)
    }
    return () => {
      watch.disconnect()
      scheme.removeEventListener("change", size)
      window.removeEventListener("pointermove", onMove)
      cancelAnimationFrame(queued)
    }
  }, [])

  return (
    <div className={cx("pointer-events-none overflow-hidden", className)} aria-hidden>
      <canvas ref={canvas} className="size-full" />
    </div>
  )
}
