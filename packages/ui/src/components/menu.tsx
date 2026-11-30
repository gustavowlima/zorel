import type { ReactNode } from "react"
import { Menu as AriaMenu, MenuItem, MenuTrigger, Popover } from "react-aria-components"

export interface MenuEntry {
  id: string
  label: string
  danger?: boolean
  disabled?: boolean
}

export interface MenuProps {
  /** The element that opens the menu: a Button. */
  trigger: ReactNode
  items: MenuEntry[]
  onAction: (id: string) => void
}

export function Menu({ trigger, items, onAction }: MenuProps) {
  return (
    <MenuTrigger>
      {trigger}
      <Popover className="zr-popover" placement="bottom end">
        <AriaMenu className="zr-menu" onAction={(key) => onAction(String(key))}>
          {items.map((item) => (
            <MenuItem key={item.id} id={item.id} isDisabled={item.disabled} className={`zr-menu-item${item.danger ? " zr-danger" : ""}`}>
              {item.label}
            </MenuItem>
          ))}
        </AriaMenu>
      </Popover>
    </MenuTrigger>
  )
}
