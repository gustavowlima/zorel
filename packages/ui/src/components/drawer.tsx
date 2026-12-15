import { Close } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { IconButton } from "./button.tsx"
import { cx } from "../cx.ts"
import { Splitter } from "./splitter.tsx"

export interface DrawerProps {
  title: ReactNode
  /** Names the region and the close button for assistive tech. */
  label: string
  closeLabel: string
  resizeLabel: string
  onClose: () => void
  children: ReactNode
  /** Footer slot (actions). */
  footer?: ReactNode
  width?: number
  min?: number
  max?: number
  onResize?: (width: number) => void
  className?: string
}

/** A right-side panel inside its screen: header with close, a body that scrolls, an optional footer; its left edge resizes. */
export function Drawer({ title, label, closeLabel, resizeLabel, onClose, children, footer, width = 360, min = 280, max = 640, onResize, className }: DrawerProps) {
  const [size, setSize] = useState(width)
  return (
    <aside aria-label={label} className={cx("zr-drawer animate-drawer-in motion-reduce:animate-none relative flex h-full min-h-0 flex-none flex-col border-l border-border bg-surface", className)} style={{ width: size }} onKeyDown={(event) => event.key === "Escape" && onClose()}>
      <Splitter label={resizeLabel} value={size} min={min} max={max} edge="left" onChange={setSize} onCommit={onResize} />
      <header className="zr-drawer-head flex min-h-(--topbar-h) flex-none items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h2 className="zr-drawer-title m-0 text-lead leading-lead font-semibold">{title}</h2>
        <IconButton icon={Close} label={closeLabel} onPress={onClose} />
      </header>
      <div className="zr-drawer-body min-h-0 flex-1 overflow-y-auto">{children}</div>
      {footer && <footer className="zr-drawer-foot flex gap-2 border-t border-border px-4 py-3">{footer}</footer>}
    </aside>
  )
}
