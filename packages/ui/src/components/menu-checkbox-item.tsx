import { Check, Minus } from "@zorel/icons"
import type { CSSProperties, KeyboardEvent, ReactNode } from "react"
import { cx } from "../cx.ts"
import { menuItemStyles } from "./looks.ts"

export type MenuCheckState = "on" | "off" | "mixed"

export interface MenuCheckboxItemProps {
  label: string
  state: MenuCheckState
  /** What sits at the end, muted (a count). */
  trailing?: ReactNode
  /** "checkbox" for a lone row, "option" inside a listbox. */
  role?: "checkbox" | "option"
  /** The row the owner of the list highlights (keyboard), as `data-focused`. */
  active?: boolean
  disabled?: boolean
  id?: string
  tabIndex?: number
  /** Positioning from a virtual list. */
  style?: CSSProperties
  className?: string
  onPress: () => void
}

const STATE_ICON = { on: Check, mixed: Minus, off: null } as const

/** A menu row whose first column is a checkbox: the same row look as MenuRow (height, hover, selected fill), a trailing slot for a count. */
export function MenuCheckboxItem({ label, state, trailing, role = "checkbox", active, disabled, id, tabIndex, style, className, onPress }: MenuCheckboxItemProps) {
  const Icon = STATE_ICON[state]
  const press = (e: KeyboardEvent) => {
    if (disabled || (e.key !== " " && e.key !== "Enter")) return
    e.preventDefault()
    onPress()
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the role is the `role` prop (checkbox or option), which the linter cannot resolve
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-checked only goes with the checkbox role and aria-selected with option; the role is a prop
    <div
      id={id}
      role={role}
      tabIndex={tabIndex}
      aria-checked={role === "checkbox" ? (state === "mixed" ? "mixed" : state === "on") : undefined}
      aria-selected={role === "option" ? state === "on" : undefined}
      aria-disabled={disabled || undefined}
      data-focused={active || undefined}
      data-disabled={disabled || undefined}
      data-state={state}
      style={style}
      className={cx(menuItemStyles(), "zr-menu-check-item group w-full hover:not-data-[disabled]:bg-control", className)}
      onClick={disabled ? undefined : onPress}
      onKeyDown={role === "checkbox" ? press : undefined}
    >
      <span className="inline-flex size-4 flex-none items-center justify-center rounded-tag border border-border-strong bg-field text-on-accent group-data-[state=on]:border-accent group-data-[state=on]:bg-accent group-data-[state=mixed]:border-accent group-data-[state=mixed]:bg-accent" aria-hidden>{Icon && <Icon size={12} />}</span>
      <span className="zr-menu-label min-w-0 flex-1 truncate">{label}</span>
      {trailing !== undefined && <span className="zr-menu-trailing flex-none text-label text-fg-dim tabular-nums">{trailing}</span>}
    </div>
  )
}
