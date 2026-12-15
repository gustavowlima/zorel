import type { ZIcon } from "@zorel/icons"
import { useEffect, useRef, type ReactNode } from "react"
import { Button as AriaButton, type PressEvent } from "react-aria-components"
import { ScrollRow } from "./scroll-row.tsx"
import { Tooltip } from "./tooltip.tsx"
import { cx } from "../cx.ts"

/** A row of tool buttons with one tab stop: Left and Right (Home, End) move focus between them. */
export function Toolbar({ label, children, scrollLabels, className }: { label: string; children: ReactNode; className?: string; /** Set: the row never wraps, it scrolls sideways with arrows named like this. */ scrollLabels?: { back: string; forward: string } }) {
  const bar = useRef<HTMLDivElement>(null)
  const tools = () => [...(bar.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])]
  // Roving tab stop: exactly one tool is tabbable (the focused one, else the first).
  const rove = (to?: HTMLElement) => {
    const all = tools()
    const stop = to ?? all.find((tool) => tool.tabIndex === 0) ?? all[0]
    for (const tool of all) tool.tabIndex = tool === stop ? 0 : -1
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
  const row = (
    <div ref={bar} role="toolbar" aria-label={label} aria-orientation="horizontal" className={cx("zr-toolbar flex flex-wrap items-center gap-0.5 p-1", scrollLabels && "flex-none flex-nowrap", className)} onKeyDown={move} onFocus={(event) => event.target instanceof HTMLElement && event.target.tagName === "BUTTON" && rove(event.target)}>
      {children}
    </div>
  )
  return scrollLabels ? <ScrollRow labels={scrollLabels}>{row}</ScrollRow> : row
}

export interface ToolButtonProps {
  icon?: ZIcon
  /** Names the tool for assistive tech (and is the tooltip). */
  label: string
  /** Text shown beside or instead of the icon (a font name, a size). */
  text?: string
  /** The keys that run it, shown after the label in the tooltip ("Negrito ⌘B"). */
  shortcut?: string
  /** A toggle tool (bold, a list): its state is exposed as `aria-pressed`. */
  pressed?: boolean
  disabled?: boolean
  /** An extra class (a handle's grab cursor). */
  className?: string
  onPress: (event: PressEvent) => void
}

/** One tool of a toolbar. The label is its accessible name and its tooltip (the app's own Tooltip), with the shortcut when it has one. */
export function ToolButton({ icon: Icon, label, text, shortcut, pressed, disabled, className, onPress }: ToolButtonProps) {
  return (
    <Tooltip text={shortcut ? <>{label} <span className="zr-tooltip-keys ml-1 text-fg-muted">{shortcut}</span></> : label}>
      <AriaButton className={cx("zr-tool inline-flex h-(--control-h-sm) min-w-(--control-h-sm) cursor-default items-center justify-center gap-1.5 rounded-item border-0 bg-transparent px-2 text-small text-fg-secondary outline-none transition-colors duration-(--dur-fast) [font-family:inherit] data-[hovered]:not-data-[disabled]:bg-hover aria-pressed:bg-accent-soft aria-pressed:text-accent-text data-[disabled]:opacity-40 motion-reduce:transition-none", className)} aria-label={label} aria-pressed={pressed} isDisabled={disabled} preventFocusOnPress onPress={onPress}>
        {Icon && <Icon size={16} strokeWidth={1.6} aria-hidden />}
        {text && <span>{text}</span>}
      </AriaButton>
    </Tooltip>
  )
}

export function ToolSeparator({ className }: { className?: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a vertical hairline between tools; an hr is a horizontal rule with its own border and margins
    <span role="separator" aria-orientation="vertical" className={cx("zr-tool-sep mx-1 h-4.5 w-px bg-border", className)} />
  )
}
