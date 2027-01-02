// A menu on a phone: it rises from the bottom edge over a dimmed page; a tap outside, Escape or a drag down closes it.
import { type ReactNode, useCallback, useContext, useRef, useSyncExternalStore } from "react"
import { Modal, ModalOverlay, OverlayTriggerStateContext, Popover, type PopoverProps } from "react-aria-components"
import { cx } from "../cx"

/** The same line as the `phone:` styles. */
const PHONE = "(max-width: 760px)"
const watch = (on: () => void) => {
  const list = globalThis.matchMedia?.(PHONE)
  list?.addEventListener?.("change", on)
  return () => list?.removeEventListener?.("change", on)
}
export const usePhone = () => useSyncExternalStore(watch, () => globalThis.matchMedia?.(PHONE).matches ?? false)

/** It goes after a popover's own look in `cx`, and replaces its size, corners and motion. Rows inside grow to a finger's size. */
const sheetStyles = cx(
  "zr-sheet flex max-h-[85%] w-full min-w-0 max-w-none flex-col overflow-hidden rounded-none rounded-t-panel border-0 border-t border-border-floating bg-float p-0 [--card-pad:0px] pb-(--safe-b) shadow-float outline-none",
  "transition-[translate] duration-(--dur) ease-out motion-reduce:transition-none data-[entering]:animate-sheet-in data-[exiting]:animate-sheet-out",
  "[&_.zr-menu]:max-h-none [&_.zr-menu]:overflow-visible [&_.zr-menu]:p-0 [&_[role=option]]:min-h-12 [&_.zr-context-sep]:mx-3 [&_.zr-context-section]:px-3",
  "[&_.zr-menu-item]:min-h-12 [&_.zr-menu-item]:gap-3 [&_.zr-menu-item]:px-3 [&_.zr-menu-item]:text-body [&_.zr-menu-item]:leading-body [&_.zr-menu-lead]:size-5 [&_.zr-menu-lead_svg]:size-5"
)

/** The finger takes the sheet down: from the handle, or from content that is scrolled to its top. Touch events, because the browser
 *  cancels pointer events once it starts to pan, and only `preventDefault` here stops that. */
export function useDragDown(close: () => void) {
  const latest = useRef(close) // a new `close` while the finger is down must not start the drag over
  latest.current = close
  return useCallback((sheet: HTMLElement | null) => {
    if (!sheet) return
    let from: { x: number; y: number; time: number } | null = null
    let distance = 0
    const start = (event: TouchEvent) => {
      from = null
      distance = 0
      for (let el = event.target as Element | null; el && el !== sheet.parentElement; el = el.parentElement) if (el.scrollTop > 0) return
      const touch = event.touches[0]!
      if (event.touches.length === 1) from = { x: touch.clientX, y: touch.clientY, time: event.timeStamp }
    }
    const move = (event: TouchEvent) => {
      if (!from) return
      const down = event.touches[0]!.clientY - from.y
      if (!distance && (down <= 0 || down < Math.abs(event.touches[0]!.clientX - from.x))) {
        from = null // a scroll or a sideways swipe
        return
      }
      event.preventDefault()
      if (!distance && down < 6) return // still a tap
      // The row under the finger moves with it: without this React Aria would take the release as a press on it.
      if (!distance) event.target?.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true }))
      distance = Math.max(1, down)
      sheet.style.transition = "none"
      sheet.style.translate = `0 ${distance}px`
    }
    const end = (event: TouchEvent) => {
      if (!from || !distance) return
      event.preventDefault() // no click after a drag
      sheet.style.transition = ""
      const flick = distance / (event.timeStamp - from.time) > 0.5
      // Closed, it keeps its offset: the exit animation starts where the finger left it.
      if (event.type === "touchend" && (flick || distance > sheet.offsetHeight / 4)) latest.current()
      else sheet.style.translate = ""
      from = null
    }
    sheet.addEventListener("touchstart", start, { passive: true })
    sheet.addEventListener("touchmove", move, { passive: false })
    sheet.addEventListener("touchend", end)
    sheet.addEventListener("touchcancel", end)
    return () => {
      sheet.removeEventListener("touchstart", start)
      sheet.removeEventListener("touchmove", move)
      sheet.removeEventListener("touchend", end)
      sheet.removeEventListener("touchcancel", end)
    }
  }, [])
}

function Panel({ className, children }: { className?: string | undefined; children: ReactNode }) {
  const state = useContext(OverlayTriggerStateContext)
  const drag = useDragDown(() => state?.close())
  return (
    <Modal ref={drag} className={cx(className, sheetStyles)}>
      <div className="flex flex-none touch-none justify-center py-2.5" aria-hidden>
        <div className="h-1 w-9 rounded-full bg-border-strong" />
      </div>
      <div className="flex min-h-0 flex-col overflow-y-auto overscroll-contain px-2 pb-2">{children}</div>
    </Modal>
  )
}

/** The sheet itself. Inside a trigger (MenuTrigger, Select, DialogTrigger) it opens with it; on its own, give `isOpen`. */
export function Sheet({ className, children, isOpen, onOpenChange }: { className?: string | undefined; children: ReactNode; isOpen?: boolean; onOpenChange?: (open: boolean) => void }) {
  return (
    <ModalOverlay isOpen={isOpen} onOpenChange={onOpenChange} isDismissable className="fixed inset-x-0 top-0 z-200 flex h-(--app-h,100dvh) items-end bg-overlay data-[entering]:animate-fade-in data-[exiting]:animate-fade-out">
      <Panel className={className}>{children}</Panel>
    </ModalOverlay>
  )
}

/** A trigger's popover; on a phone, a sheet. */
export function PopoverOrSheet({ className, children, ...popover }: Omit<PopoverProps, "className" | "children"> & { className: string; children: ReactNode }) {
  // Without a trigger around it (`triggerRef`), it is the owner who opens and closes it.
  const own = popover.triggerRef && { isOpen: !!popover.isOpen, ...(popover.onOpenChange && { onOpenChange: popover.onOpenChange }) }
  if (usePhone()) return <Sheet className={className} {...own}>{children}</Sheet>
  return <Popover className={className} {...popover}>{children}</Popover>
}
