import { Check, type ZIcon } from "@zorel/icons"
import type { ReactNode, Ref } from "react"
import { MenuLead } from "./menu-lead"
import { cx } from "../cx"
import { menuItemStyles } from "./looks"

export interface MenuRowProps {
  /** The row's DOM id: a combobox points at the active option with `aria-activedescendant`. */
  id?: string
  /** A mark of the row's own (an avatar, a face) in the icon column, in place of `icon`. */
  mark?: ReactNode
  label: string
  /** A line under the label. */
  description?: string
  icon?: ZIcon
  /** An artifact kind: the icon takes its identity colour. */
  kindId?: string
  /** Value pickers use "check" to omit the icon column. Selection always appears on the right. */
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
export function MenuRow({ id, mark, kindId, label, description, icon, lead = "icon", shortcut, trailing, checked, active, tone = "default", labelFont, disabled, role = "menuitem", rowRef, onHover, onPress, className }: MenuRowProps) {
  return (
    <li role="none">
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-selected is only set when the role prop is "option" */}
      <button
        ref={rowRef}
        id={id}
        type="button"
        role={role}
        disabled={disabled}
        aria-keyshortcuts={shortcut}
        aria-selected={role === "option" ? !!active : undefined}
        aria-current={checked || undefined}
        data-checked={checked || undefined}
        data-focused={active || undefined}
        className={cx(menuItemStyles({ tone }), "zr-context-item w-full justify-between border-0 bg-transparent text-left [font-family:inherit] focus:bg-hover focus:text-fg enabled:hover:bg-hover enabled:hover:text-fg disabled:opacity-50", tone === "danger" && "focus:bg-danger-soft enabled:hover:bg-danger-soft", className)}
        onPointerMove={onHover}
        onClick={onPress}
      >
        {mark !== undefined ? <span className="inline-flex flex-none items-center justify-center">{mark}</span> : lead === "icon" && <MenuLead icon={icon} kindId={kindId} />}
        <span className="zr-menu-label min-w-0 flex-1 [overflow-wrap:anywhere]" {...(labelFont ? { style: { fontFamily: labelFont } } : {})}>
          {label}
          {description && <span className="zr-menu-desc block text-label leading-label text-fg-muted">{description}</span>}
        </span>
        {trailing !== undefined && <span className="zr-menu-trailing flex-none text-label leading-label text-fg-muted tabular-nums">{trailing}</span>}
        {shortcut && <kbd className="zr-context-keys text-label leading-label text-fg-dim [font-family:inherit]" aria-hidden>{shortcut}</kbd>}
        {checked && <Check size={16} aria-hidden className="zr-menu-check ml-auto flex-none text-fg-secondary" />}
      </button>
    </li>
  )
}
