import { type Placement, autoUpdate, computePosition, flip, offset as offsetBy, shift, size } from "@floating-ui/dom"
import { type CSSProperties, type HTMLAttributes, type ReactNode, useEffect, useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"
import { cx } from "../cx.ts"
import { popoverStyles } from "./looks.ts"

export type FloatingPoint = { x: number; y: number }
/** A caret or any box in viewport pixels. */
export type FloatingRect = { left: number; top: number; width: number; height: number }
/** What the panel sits beside: an element (a button), the pointer, or a measured box (a caret). */
export type FloatingAnchor = Element | FloatingPoint | FloatingRect

const EDGE = 8
/** A tall panel (a board's menu has ~20 rows) is never shorter than this, even beside the window's edge: it scrolls instead. */
const MIN_FIT = 160

const rectOf = (anchor: FloatingAnchor): DOMRect => {
  if (anchor instanceof Element) return anchor.getBoundingClientRect()
  const box = "left" in anchor ? anchor : { left: anchor.x, top: anchor.y, width: 0, height: 0 }
  return new DOMRect(box.left, box.top, box.width, box.height)
}

export interface FloatingPanelProps extends Omit<HTMLAttributes<HTMLDivElement>, "style"> {
  anchor: FloatingAnchor
  /** Where it opens; it flips to the other side and shifts to stay inside the window. */
  placement?: Placement
  /** A context menu may shift across its anchor to use the entire viewport. */
  fitViewport?: boolean
  /** Gap to the anchor, px. */
  gap?: number
  style?: CSSProperties
  /** Given: Escape, a press outside or the window losing focus ask to close. Absent: the owner closes it. */
  onDismiss?: () => void
  /** Give focus back to where it was when the panel opened, once it closes. */
  restoreFocus?: boolean
  /** No card around the content (no border, fill, padding or column): the content is its own surface, like a comment's pin and field. */
  bare?: boolean
  /** The window losing focus closes it too (a menu). False for a box with typed text, which must survive a switch of window. */
  closeOnBlur?: boolean
  children: ReactNode
}

/** The one floating card: in a portal on the body, placed with flip and shift, closed by outside press and Escape. */
export function FloatingPanel({ anchor, placement = "bottom-start", gap = 0, fitViewport = false, style, onDismiss, restoreFocus = false, bare = false, closeOnBlur = true, children, className, ...rest }: FloatingPanelProps) {
  const panel = useRef<HTMLDivElement>(null)
  const dismiss = useRef(onDismiss)
  dismiss.current = onDismiss
  const watching = onDismiss !== undefined
  const key = anchor instanceof Element ? anchor : "left" in anchor ? `${anchor.left},${anchor.top},${anchor.width},${anchor.height}` : `${anchor.x},${anchor.y}`

  // Placed from its real size before the first paint: never shown clipped or touching an edge.
  useLayoutEffect(() => {
    const el = panel.current
    if (!el) return
    const reference = { getBoundingClientRect: () => rectOf(anchor), ...(anchor instanceof Element ? { contextElement: anchor } : {}) }
    const place = () =>
      void computePosition(reference, el, {
        strategy: "fixed", placement,
        middleware: [
          offsetBy(gap), flip({ padding: EDGE }), shift({ padding: EDGE, crossAxis: fitViewport }),
          !fitViewport && size({ padding: EDGE, apply: ({ availableHeight }) => {
            el.style.maxHeight = `${Math.min(window.innerHeight - EDGE * 2, Math.max(availableHeight, MIN_FIT))}px`
          } })
        ]
      }).then(({ x, y }) => {
        el.style.left = `${x}px`
        el.style.top = `${Math.max(EDGE, Math.min(y, window.innerHeight - el.offsetHeight - EDGE))}px`
        el.style.opacity = ""
      })
    return autoUpdate(reference as Element, el, place)
  }, [key, placement, gap, fitViewport])

  useEffect(() => {
    if (!restoreFocus) return
    const before = document.activeElement
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true })
    }
  }, [restoreFocus])

  useEffect(() => {
    if (!watching) return
    const away = (event: Event) => !panel.current?.contains(event.target as Node) && dismiss.current?.()
    const onEscape = (event: KeyboardEvent) => event.key === "Escape" && dismiss.current?.()
    const close = () => dismiss.current?.()
    window.addEventListener("pointerdown", away)
    window.addEventListener("keydown", onEscape)
    if (closeOnBlur) window.addEventListener("blur", close)
    return () => {
      window.removeEventListener("pointerdown", away)
      window.removeEventListener("keydown", onEscape)
      if (closeOnBlur) window.removeEventListener("blur", close)
    }
  }, [watching])

  return createPortal(
    <div ref={panel} className={cx(bare ? "" : popoverStyles, "zr-floating fixed z-200 flex animate-float-in transition-opacity duration-(--dur-fast) ease-out motion-reduce:animate-none", bare ? "" : "min-w-[min(12.5rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] flex-col overflow-x-hidden overflow-y-auto overscroll-contain", className)} style={{ opacity: 0, maxHeight: `calc(100dvh - ${EDGE * 2}px)`, ...style }} {...rest}>
      {children}
    </div>,
    document.body
  )
}
