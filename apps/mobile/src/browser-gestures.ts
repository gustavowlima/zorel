// The browser page's touch layer: tap clicks, drag scrolls (or pans a zoomed page while watching), pinch zooms (only on
// the phone), a long press asks what to do ("Drag from here" makes the next drag hold that point). Taps and drags become page frames through browser.ts; the zoom lives here.
import type { PanelFrame } from "@zorel/contracts/browser"
import { useMemo, useRef, useState } from "react"
import { type GestureResponderHandlers, PanResponder } from "react-native"
import { dragFrame, type Mode, NO_ZOOM, pinch, type Size, scrollFrame, tapFrame, type Zoom } from "./browser"

const LONG_PRESS_MS = 500
const MOVE_SLOP = 8
const TAP_RING_MS = 400

export type Point = { x: number; y: number }
export type PressOption = "options" | "double" | "drag" | "zoom" | "type"

export type BrowserGestures = {
  panHandlers: GestureResponderHandlers
  zoom: Zoom
  setZoom: (z: Zoom) => void
  ring: Point | undefined // where the last tap flashes, or what the next drag holds
  press: (option: PressOption, at: Point) => void // a long-press sheet choice
}

export function useBrowserGestures(o: { mode: Mode; view: Size; frameWidth: number | undefined; send: (f: PanelFrame) => void; onLongPress: (at: Point) => void }): BrowserGestures {
  const [zoom, setZoom] = useState<Zoom>(NO_ZOOM)
  const [ring, setRing] = useState<Point | undefined>(undefined)
  // The responder is made once: it reads the latest values through this ref.
  const now = useRef({ ...o, zoom })
  now.current = { ...o, zoom }
  const hold = useRef<Point | undefined>(undefined) // the page's point the next drag moves
  const gesture = useRef({ start: { x: 0, y: 0 }, last: { x: 0, y: 0 }, moved: false, pinchFrom: 0, long: false, timer: undefined as ReturnType<typeof setTimeout> | undefined })

  const responder = useMemo(
    () => {
      const letGo = () => {
        if (!hold.current) return
        if (gesture.current.moved) now.current.send(dragFrame("up", hold.current, now.current.view, now.current.zoom))
        hold.current = undefined
        setRing(undefined)
      }
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          const g = gesture.current
          const p = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }
          g.start = p
          g.last = p
          g.moved = false
          g.long = false
          g.pinchFrom = 0
          if (g.timer) clearTimeout(g.timer)
          if (hold.current && now.current.mode !== "control") hold.current = undefined
          if (hold.current) return
          g.timer = setTimeout(() => {
            if (g.moved || now.current.mode !== "control") return
            g.long = true
            now.current.onLongPress(g.start)
          }, LONG_PRESS_MS)
        },
        onPanResponderMove: (e) => {
          const g = gesture.current
          const n = now.current
          const touches = e.nativeEvent.touches
          if (touches.length >= 2 && !hold.current) {
            const [a, b] = [touches[0]!, touches[1]!]
            const distance = Math.hypot(a.locationX - b.locationX, a.locationY - b.locationY)
            const focal = { x: (a.locationX + b.locationX) / 2, y: (a.locationY + b.locationY) / 2 }
            if (g.pinchFrom > 0) setZoom((z) => pinch(z, focal, distance / g.pinchFrom, n.view))
            g.pinchFrom = distance
            g.moved = true
            return
          }
          const p = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }
          if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) < MOVE_SLOP) return
          if (hold.current && !g.moved) n.send(dragFrame("down", hold.current, n.view, n.zoom))
          g.moved = true
          const drag = { dx: p.x - g.last.x, dy: p.y - g.last.y }
          g.last = p
          if (hold.current) {
            hold.current = { x: hold.current.x + drag.dx, y: hold.current.y + drag.dy }
            setRing(hold.current)
            n.send(dragFrame("move", hold.current, n.view, n.zoom))
            return
          }
          if (n.mode === "control") n.send(scrollFrame(p, n.view, n.zoom, drag, n.frameWidth))
          else if (n.zoom.scale > 1) setZoom((z) => pinch({ ...z, x: z.x + drag.dx, y: z.y + drag.dy }, p, 1, n.view))
        },
        onPanResponderRelease: () => {
          const g = gesture.current
          const n = now.current
          if (g.timer) clearTimeout(g.timer)
          if (hold.current) return letGo()
          if (g.moved || g.long || n.mode !== "control") return
          n.send(tapFrame(g.start, n.view, n.zoom))
          setRing(g.start)
          setTimeout(() => setRing(undefined), TAP_RING_MS)
        },
        onPanResponderTerminate: () => {
          const g = gesture.current
          if (g.timer) clearTimeout(g.timer)
          letGo()
        }
      })
    },
    []
  )

  const press = (option: PressOption, at: Point) => {
    const { view, send } = now.current
    if (option === "options") send(tapFrame(at, view, zoom, 1, "right"))
    else if (option === "double") send(tapFrame(at, view, zoom, 2))
    else if (option === "drag") {
      hold.current = at
      setRing(at)
    } else if (option === "zoom") setZoom((z) => pinch(z, at, 2, view))
    else send(tapFrame(at, view, zoom))
  }

  return { panHandlers: responder.panHandlers, zoom, setZoom, ring, press }
}
