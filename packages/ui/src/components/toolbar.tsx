import type { LucideIcon } from "lucide-react"
import { useEffect, useRef, type ReactNode } from "react"

/** A row of tool buttons with one tab stop: Left and Right (Home, End) move focus between them. */
export function Toolbar({ label, children }: { label: string; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null)
  const tools = () => [...(bar.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])]
  // Roving tab stop: exactly one tool is tabbable (the focused one, else the first).
  const rove = (to?: HTMLElement) => {
    const all = tools()
    const stop = to ?? all.find((tool) => tool.tabIndex === 0) ?? all[0]
    all.forEach((tool) => (tool.tabIndex = tool === stop ? 0 : -1))
  }
  useEffect(() => rove())
  const move = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    const edge = event.key === "Home" ? 0 : event.key === "End" ? -1 : null
    if (!step && edge === null) return
    event.preventDefault()
    const all = tools()
    if (all.length === 0) return
    const at = all.indexOf(document.activeElement as HTMLElement)
    const next = edge !== null ? (edge === 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length
    rove(all[next])
    all[next]?.focus()
  }
  return (
    <div ref={bar} role="toolbar" aria-label={label} aria-orientation="horizontal" className="zr-toolbar" onKeyDown={move} onFocus={(event) => event.target instanceof HTMLElement && event.target.tagName === "BUTTON" && rove(event.target)}>
      {children}
    </div>
  )
}

export interface ToolButtonProps {
  icon?: LucideIcon
  /** Names the tool for assistive tech (and is the tooltip). */
  label: string
  /** Text shown beside or instead of the icon (a font name, a size). */
  text?: string
  /** A toggle tool (bold, a list): its state is exposed as `aria-pressed`. */
  pressed?: boolean
  disabled?: boolean
  onPress: () => void
}

export function ToolButton({ icon: Icon, label, text, pressed, disabled, onPress }: ToolButtonProps) {
  return (
    <button
      type="button"
      className="zr-tool"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      {Icon && <Icon size={16} strokeWidth={1.6} aria-hidden />}
      {text && <span>{text}</span>}
    </button>
  )
}

export function ToolSeparator() {
  return <span role="separator" aria-orientation="vertical" className="zr-tool-sep" />
}
