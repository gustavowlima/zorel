import { Check, ChevronDown, type ZIcon } from "@zorel/icons"
import { buttonStyles } from "./button"
import { cx } from "../cx"
import { MenuLead } from "./menu-lead"
import { PopoverOrSheet } from "./sheet"
import { menuItemStyles, menuSectionStyles, menuStyles, menuPopoverStyles, selectChevronStyles, selectTriggerStyles } from "./looks"
import { useContext, type CSSProperties, type ReactNode } from "react"
import type { ControlSize } from "./control-size"
import { Button, Header, ListBox, ListBoxItem, ListBoxSection, Select as AriaSelect, SelectStateContext, SelectValue } from "react-aria-components"

export interface SelectOption {
  id: string
  label: string
  /** How the option itself is drawn (a font list shows each name in its own family). */
  style?: CSSProperties
  icon?: ZIcon
  /** A small mark before the label, in the list and in the closed select (an agent's face). It takes the first column: the check goes to the end of the row. */
  mark?: ReactNode
  /** Muted, after the label, in the list only: what tells two options apart (an agent's role). */
  hint?: string | undefined
  /** The heading the option sits under; options of a group come together, in the order they are given. */
  group?: string
}

export interface SelectProps {
  label: string
  options: SelectOption[]
  value: string | null
  onChange: (id: string) => void
  placeholder?: string
  size?: ControlSize
  /** `toolbar`: quiet like a ToolButton (no fill or border at rest, fitted to its text), for a row of tools. `filter`: the tray of the tabs beside it, for what narrows a page. */
  variant?: "field" | "filter" | "toolbar"
  /** Only for `toolbar`: the least width of the closed select, so a short value does not jump. */
  minWidth?: number
  /** What the closed select says, when it is not the label of the chosen option (the value in effect, "Mixed"). */
  display?: string
  /** Text before the value in the closed select, for a filter with no label of its own ("Agent:"). */
  prefix?: string
  /** Value pickers use "check" to omit the icon column. Selection always appears on the right. */
  lead?: "icon" | "check"
  className?: string
}

/** React Aria reads the options from a hidden first pass, outside the Select's state: a `Popover` renders them there, a `Modal`
 *  would render nothing and leave the phone's Select empty. */
function SelectOverlay({ className, children }: { className: string; children: ReactNode }) {
  if (!useContext(SelectStateContext)) return children
  return <PopoverOrSheet className={className} offset={4}>{children}</PopoverOrSheet>
}

export function Select({ label, options, value, onChange, placeholder, size = "md", variant = "field", minWidth, display, prefix, lead = "check", className }: SelectProps) {
  const marked = options.some((o) => o.mark)
  const row = (option: SelectOption) => (
    <ListBoxItem key={option.id} id={option.id} textValue={option.label} className={menuItemStyles()} style={option.style}>
      {({ isSelected }) => (
        <>
          {marked ? <span className="grid size-5 flex-none place-items-center">{option.mark}</span> : lead === "icon" && <MenuLead icon={option.icon} />}
          <span className={cx("zr-menu-label min-w-0 flex-1", option.hint ? "flex items-baseline gap-2" : "[overflow-wrap:anywhere]")}>
            {option.hint ? <span className="flex-none truncate [.zr-menu_&]:max-w-2/3">{option.label}</span> : option.label}
            {option.hint && <span className="zr-select-hint max-w-56 min-w-0 truncate text-label leading-label text-fg-muted">{option.hint}</span>}
          </span>
          {isSelected && <Check size={16} aria-hidden className="zr-menu-check ml-auto flex-none text-fg-secondary" />}
        </>
      )}
    </ListBoxItem>
  )
  const groups = [...new Set(options.map((o) => o.group))]
  return (
    <AriaSelect aria-label={label} selectedKey={value} onSelectionChange={(key) => key !== null && onChange(String(key))} placeholder={placeholder} className={cx("zr-select", className)} data-variant={variant}>
      <Button className={cx(buttonStyles({ variant: "secondary", size: "md" }), selectTriggerStyles({ variant, size }))} data-size={size} data-variant={variant} style={minWidth ? { minWidth } : undefined} {...{ title: label }}>
        {prefix && <span className="flex-none text-fg-muted">{prefix}</span>}
        {display !== undefined ? <span className="zr-select-display mr-auto">{display}</span> : <SelectValue className="zr-select-value mr-auto inline-flex min-w-0 items-center gap-2" />}
        <ChevronDown size={16} aria-hidden className={selectChevronStyles} />
      </Button>
      <SelectOverlay className={cx(menuPopoverStyles, "zr-select-pop min-w-(--trigger-width)")}>
        <ListBox className={menuStyles}>
          {groups.map((group) => {
            const items = options.filter((o) => o.group === group).map(row)
            return group === undefined ? (
              items
            ) : (
              <ListBoxSection key={group}>
                <Header className={menuSectionStyles}>{group}</Header>
                {items}
              </ListBoxSection>
            )
          })}
        </ListBox>
      </SelectOverlay>
    </AriaSelect>
  )
}
