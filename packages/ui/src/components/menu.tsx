import type { ReactNode } from "react"
import { Menu as AriaMenu, MenuItem, MenuTrigger, Popover } from "react-aria-components"

export interface MenuEntry {
  id: string
  label: string
  danger?: boolean
  disabled?: boolean
  /** The one in use (the open workspace, the current choice): a check at the row's end. */
  checked?: boolean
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
            <MenuItem key={item.id} id={item.id} isDisabled={item.disabled} className={`zr-menu-item${item.danger ? " zr-danger" : ""}`} data-checked={item.checked || undefined} aria-current={item.checked || undefined}>
              <span className="zr-menu-label">{item.label}</span>
            </MenuItem>
          ))}
        </AriaMenu>
      </Popover>
    </MenuTrigger>
  )
}
