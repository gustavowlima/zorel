// The shapes entry of the options bar: one button (the current kind) that opens a floating panel with a search field over a grid
// of every kind. Picking a kind writes it to the host and closes the panel.
import type { ShapeKind } from "@zorel/board-core"
import { FloatingPanel, ToolButton } from "@zorel/ui"
import { ChevronDown } from "@zorel/icons"
import { useRef, useState } from "react"
import { m } from "../messages"
import type { ControlHost } from "./host"
import { shapeIcon } from "./shape-icons"
import { keepFocus, SHAPES_PANEL, ShapeGrid } from "./shape-grid"

export function ShapePicker({ host }: { host: ControlHost }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const current = host.get("shape") as ShapeKind
  const close = () => setOpen(false)
  // The button handles its own press (and stops the click); the span catches a click on the arrow beside it.
  const toggle = () => (open ? close() : setOpen(true))
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the click only widens the hit area to the arrow; the button inside is the keyboard path. */}
      <span ref={anchor} className="brd-shapes-anchor" onClick={toggle}>
        <ToolButton label={m("barMoreShapes")} icon={shapeIcon(current)} pressed={open} onPress={toggle} />
        <ChevronDown size={12} aria-hidden className="brd-shapes-chev" />
      </span>
      {open && anchor.current && (
        <FloatingPanel anchor={anchor.current} placement="top" gap={8} onDismiss={close} restoreFocus className={SHAPES_PANEL} role="dialog" aria-label={m("shapes")} onMouseDown={keepFocus}>
          <ShapeGrid current={current} onPick={(k) => { host.set({ shape: k }); close() }} />
        </FloatingPanel>
      )}
    </>
  )
}
