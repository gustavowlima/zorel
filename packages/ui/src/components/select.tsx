import { ChevronDown } from "lucide-react"
import type { ControlSize } from "./control-size.ts"
import { Button, ListBox, ListBoxItem, Popover, Select as AriaSelect, SelectValue } from "react-aria-components"

export interface SelectProps {
  label: string
  options: Array<{ id: string; label: string }>
  value: string | null
  onChange: (id: string) => void
  placeholder?: string
  size?: ControlSize
}

export function Select({ label, options, value, onChange, placeholder, size = "md" }: SelectProps) {
  return (
    <AriaSelect aria-label={label} selectedKey={value} onSelectionChange={(key) => key !== null && onChange(String(key))} placeholder={placeholder} className="zr-select">
      <Button className="zr-button zr-button-secondary zr-size-md zr-select-trigger" data-size={size}>
        <SelectValue />
        <ChevronDown size={14} aria-hidden className="zr-select-chevron" />
      </Button>
      <Popover className="zr-popover zr-select-pop">
        <ListBox className="zr-menu">
          {options.map((option) => <ListBoxItem key={option.id} id={option.id} className="zr-menu-item">{option.label}</ListBoxItem>)}
        </ListBox>
      </Popover>
    </AriaSelect>
  )
}
