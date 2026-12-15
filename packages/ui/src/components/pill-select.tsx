import { ChevronDown } from "@zorel/icons"
import type { ReactNode } from "react"
import { Button, Collection, Header, ListBox, ListBoxItem, ListBoxSection, Popover, Select as AriaSelect, SelectValue } from "react-aria-components"
import { buttonStyles } from "./button.tsx"
import { cx } from "../cx.ts"
import { menuItemStyles, menuStyles, popoverStyles, selectTriggerStyles } from "./looks.ts"

export interface PillOption {
  id: string
  label: string
  /** A heading the option sits under; options with the same group are listed together, in the order they come. */
  group?: string
  /** A small mark before the label (an agent's face). */
  mark?: ReactNode
}

export interface PillSelectProps {
  /** The accessible name. */
  label: string
  options: PillOption[]
  value: string | null
  onChange: (id: string) => void
  /** Text before the value in the trigger ("Channel:"). */
  lead?: string
  /** `filled` is a form field's height; `pill` a filter's. */
  size?: "pill" | "filled"
  placeholder?: string
  isDisabled?: boolean
  className?: string
}

function Item({ option }: { option: PillOption }) {
  return (
    <ListBoxItem id={option.id} textValue={option.label} className={menuItemStyles()}>
      {option.mark}
      <span>{option.label}</span>
    </ListBoxItem>
  )
}

/** A select for filters and forms: a lead, a mark in front of each option and group headings, on React Aria's Select. */
export function PillSelect({ label, options, value, onChange, lead, size = "pill", placeholder, isDisabled, className }: PillSelectProps) {
  const groups: Array<{ name: string | undefined; items: PillOption[] }> = []
  for (const option of options) {
    const found = groups.find((g) => g.name === option.group)
    if (found) found.items.push(option)
    else groups.push({ name: option.group, items: [option] })
  }
  return (
    <AriaSelect
      aria-label={label}
      selectedKey={value}
      onSelectionChange={(key) => key !== null && onChange(String(key))}
      placeholder={placeholder}
      isDisabled={isDisabled}
      className={cx("zr-select zr-pill-select", size === "filled" ? "flex w-full" : "inline-flex", className)}
    >
      <Button className={cx(buttonStyles({ variant: "secondary", size: "sm" }), selectTriggerStyles({ size: size === "filled" ? "md" : "sm" }), "zr-pill-trigger min-w-0 gap-1.5", size === "filled" ? "w-full text-body" : "rounded-full")}>
        {lead && <span className="zr-pill-lead text-fg-muted">{lead}</span>}
        <SelectValue className="zr-pill-value inline-flex min-w-0 items-center gap-1.5 truncate" />
        <ChevronDown size={16} aria-hidden />
      </Button>
      <Popover className={popoverStyles}>
        <ListBox className={menuStyles}>
          {groups.map((group) =>
            group.name === undefined ? (
              <Collection key="ungrouped">{group.items.map((o) => <Item key={o.id} option={o} />)}</Collection>
            ) : (
              <ListBoxSection key={group.name}>
                <Header className="zr-pill-group px-3 pt-2 pb-1 text-label leading-label font-semibold text-fg-muted">{group.name}</Header>
                <Collection>{group.items.map((o) => <Item key={o.id} option={o} />)}</Collection>
              </ListBoxSection>
            )
          )}
        </ListBox>
      </Popover>
    </AriaSelect>
  )
}
