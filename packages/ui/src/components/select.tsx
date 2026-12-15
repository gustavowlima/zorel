import { Check, ChevronDown, type ZIcon } from "@zorel/icons"
import { buttonStyles } from "./button.tsx"
import { cx } from "../cx.ts"
import { MenuLead } from "./menu-lead.tsx"
import { menuItemStyles, menuStyles, popoverStyles, selectChevronStyles, selectTriggerStyles } from "./looks.ts"
import type { CSSProperties } from "react"
import type { ControlSize } from "./control-size.ts"
import { Button, ListBox, ListBoxItem, Popover, Select as AriaSelect, SelectValue } from "react-aria-components"

export interface SelectProps {
  label: string
  /** `style`: how the option itself is drawn (a font list shows each name in its own family). */
  options: Array<{ id: string; label: string; style?: CSSProperties; icon?: ZIcon }>
  value: string | null
  onChange: (id: string) => void
  placeholder?: string
  size?: ControlSize
  /** `toolbar`: quiet like a ToolButton (no fill or border at rest, fitted to its text), for a row of tools. */
  variant?: "field" | "toolbar"
  /** Only for `toolbar`: the least width of the closed select, so a short value does not jump. */
  minWidth?: number
  /** What the closed select says, when it is not the label of the chosen option (the value in effect, "Mixed"). */
  display?: string
  /** The first column of the list: each option's icon, or a check mark on the chosen one (a pure value pick: sizes, levels). */
  lead?: "icon" | "check"
  className?: string
}

export function Select({ label, options, value, onChange, placeholder, size = "md", variant = "field", minWidth, display, lead = "check", className }: SelectProps) {
  return (
    <AriaSelect aria-label={label} selectedKey={value} onSelectionChange={(key) => key !== null && onChange(String(key))} placeholder={placeholder} className={cx("zr-select", className)} data-variant={variant}>
      <Button className={cx(buttonStyles({ variant: "secondary", size: "md" }), selectTriggerStyles({ variant, size }))} data-size={size} data-variant={variant} style={minWidth ? { minWidth } : undefined} {...{ title: label }}>
        {display !== undefined ? <span className="zr-select-display">{display}</span> : <SelectValue className="zr-select-value inline-flex min-w-0 items-center gap-2" />}
        <ChevronDown size={16} aria-hidden className={selectChevronStyles} />
      </Button>
      <Popover className={cx(popoverStyles, "zr-select-pop min-w-(--trigger-width)")} offset={4}>
        <ListBox className={menuStyles}>
          {options.map((option) => (
            <ListBoxItem key={option.id} id={option.id} textValue={option.label} className={menuItemStyles()} style={option.style}>
              {({ isSelected }) => (
                <>
                  <MenuLead lead={lead} icon={option.icon} selected={isSelected} />
                  <span className="zr-menu-label min-w-0 flex-1">{option.label}</span>
                  {isSelected && lead === "icon" && <Check size={16} aria-hidden className="zr-menu-check ml-auto flex-none text-fg-secondary" />}
                </>
              )}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </AriaSelect>
  )
}
