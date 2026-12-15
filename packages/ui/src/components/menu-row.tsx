import { Check, type ZIcon } from "@zorel/icons"
import type { ReactNode, Ref } from "react"
import { MenuLead } from "./menu-lead.tsx"
import { cx } from "../cx.ts"
import { menuItemStyles } from "./looks.ts"

export interface MenuRowProps {
  label: string
  /** A line under the label. */
  description?: string
  icon?: ZIcon
  /** The first column: the icon, or a check mark for a value picker. */
  lead?: "icon" | "check"
  /** What sits at the end, muted (a count). */
  trailing?: ReactNode
  /** The keys that run it, drawn at the end. */
  shortcut?: string
  /** The one in use: the selected colour and a check mark. */
  checked?: boolean
  /** The row the owner of the list highlights (keyboard), as `data-focused`. */
  active?: boolean
  tone?: "default" | "danger"
  disabled?: boolean
  /** "menuitem" in a menu, "option" in a listbox. */
  role?: "menuitem" | "option"
  /** A CSS font-family for the label (a font picker shows each option in its own face). */
  labelFont?: string
  rowRef?: Ref<HTMLButtonElement>
  /** The pointer moved onto the row: the owner makes it the active one. */
  onHover?: () => void
  onPress: () => void
  className?: string
}

/** A row of a menu or a listbox: icon column, label, optional description and shortcut. Tokens only. */
export function MenuRow({ label, description, icon, lead = "icon", shortcut, trailing, checked, active, tone = "default", labelFont, disabled, role = "menuitem", rowRef, onHover, onPress, className }: MenuRowProps) {
  return (
    <li role="none">
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-selected is only set when the role prop is "option" */}
      <button
        ref={rowRef}
        type="button"
        role={role}
        disabled={disabled}
        aria-keyshortcuts={shortcut}
        aria-selected={role === "option" ? !!active : undefined}
        aria-current={checked || undefined}
        data-checked={checked || undefined}
        data-focused={active || undefined}
        className={cx(menuItemStyles({ tone }), "zr-context-item w-full justify-between border-0 bg-transparent text-left [font-family:inherit] focus:bg-control enabled:hover:bg-control disabled:opacity-50", tone === "danger" && "focus:bg-danger-soft enabled:hover:bg-danger-soft", className)}
        onPointerMove={onHover}
        onClick={onPress}
      >
        <MenuLead lead={lead} icon={icon} selected={checked} />
        <span className="zr-menu-label min-w-0 flex-1 [overflow-wrap:anywhere]" {...(labelFont ? { style: { fontFamily: labelFont } } : {})}>
          {label}
          {description && <span className="zr-menu-desc block text-label leading-label text-fg-muted">{description}</span>}
        </span>
        {checked && lead === "icon" && <Check size={16} aria-hidden className="zr-menu-check ml-auto flex-none text-fg-secondary" />}
        {trailing !== undefined && <span className="zr-menu-trailing flex-none text-label leading-label text-fg-muted tabular-nums">{trailing}</span>}
        {shortcut && <kbd className="zr-context-keys text-label leading-label text-fg-muted [font-family:inherit]" aria-hidden>{shortcut}</kbd>}
      </button>
    </li>
  )
}
