import { Check, type ZIcon } from "@zorel/icons"
import type { ReactNode } from "react"
import { MenuLead } from "./menu-lead.tsx"
import { Menu as AriaMenu, MenuItem, MenuTrigger, Popover } from "react-aria-components"
import { menuItemStyles, menuStyles, popoverStyles } from "./looks.ts"

export interface MenuEntry {
  id: string
  label: string
  danger?: boolean
  disabled?: boolean
  /** The one in use (the open workspace, the current choice): a check at the row's end. */
  checked?: boolean
  icon?: ZIcon
  /** An artifact kind: its icon is drawn in the kind's identity colour. */
  kindId?: string | undefined
}

export interface MenuProps {
  /** The element that opens the menu: a Button. */
  trigger: ReactNode
  items: MenuEntry[]
  onAction: (id: string) => void
  /** The first column: each row's icon, or a check mark on the chosen row (a value picker). */
  lead?: "icon" | "check"
}

export function Menu({ trigger, items, onAction, lead }: MenuProps) {
  return (
    <MenuTrigger>
      {trigger}
      <Popover className={popoverStyles} placement="bottom end" offset={4}>
        <AriaMenu className={menuStyles} onAction={(key) => onAction(String(key))}>
          {items.map((item) => (
            <MenuItem key={item.id} id={item.id} isDisabled={item.disabled} className={menuItemStyles({ tone: item.danger ? "danger" : "default" })} data-checked={item.checked || undefined} aria-current={item.checked || undefined}>
              {lead && <MenuLead lead={lead} icon={item.icon} kindId={item.kindId} selected={item.checked} />}
              <span className="zr-menu-label min-w-0 flex-1">{item.label}</span>
              {item.checked && lead !== "check" && <Check size={16} aria-hidden className="zr-menu-check ml-auto flex-none text-fg-secondary" />}
            </MenuItem>
          ))}
        </AriaMenu>
      </Popover>
    </MenuTrigger>
  )
}
