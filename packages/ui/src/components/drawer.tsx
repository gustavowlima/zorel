import { X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { IconButton } from "./button.tsx"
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
}

/** A right-side panel inside its screen: header with close, a body that scrolls, an optional footer; its left edge resizes. */
export function Drawer({ title, label, closeLabel, resizeLabel, onClose, children, footer, width = 360, min = 280, max = 640, onResize }: DrawerProps) {
  const [size, setSize] = useState(width)
  return (
    <aside role="complementary" aria-label={label} className="zr-drawer" style={{ width: size }} onKeyDown={(event) => event.key === "Escape" && onClose()}>
      <Splitter label={resizeLabel} value={size} min={min} max={max} edge="left" onChange={setSize} onCommit={onResize} />
      <header className="zr-drawer-head">
        <h2 className="zr-drawer-title">{title}</h2>
        <IconButton icon={X} label={closeLabel} onPress={onClose} />
      </header>
      <div className="zr-drawer-body">{children}</div>
      {footer && <footer className="zr-drawer-foot">{footer}</footer>}
    </aside>
  )
}
