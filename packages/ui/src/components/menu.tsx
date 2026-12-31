import { Check, type ZIcon } from "@zorel/icons"
import { Fragment, type ReactNode } from "react"
import { MenuLead } from "./menu-lead"
import { PopoverOrSheet } from "./sheet"
import { Menu as AriaMenu, Header, MenuItem, MenuSection, MenuTrigger, Separator, Text } from "react-aria-components"
import { cx } from "../cx"
import { menuItemStyles, menuSectionStyles, menuStyles, menuPopoverStyles } from "./looks"
import { actionIcon, isRow, menuGroups, type MenuRule } from "./menu-entries"

export interface MenuEntry {
  type?: "item"
  id: string
  label: string
  /** A line under the label: what choosing it does. */
  hint?: string | undefined
  danger?: boolean | undefined
  disabled?: boolean | undefined
  /** The one in use (the open workspace, the current choice): a check at the row's end. */
  checked?: boolean | undefined
  icon?: ZIcon | undefined
  /** An artifact kind: its icon is drawn in the kind's identity colour. */
  kindId?: string | undefined
  /** What sits at the end, muted (a count). */
  trailing?: ReactNode
  /** The keys that run it, drawn at the end. */
  shortcut?: string | undefined
}

export interface MenuProps {
  /** The element that opens the menu: a Button. */
  trigger: ReactNode
  /** Rows, dividers and headings: the same entries a `ContextMenu` takes. */
  items: readonly (MenuEntry | MenuRule)[]
  onAction: (id: string) => void
  /** Value pickers use "check" to omit the icon column. Selection always appears on the right. */
  lead?: "icon" | "check"
  /** The icon of a row by its id, before the table of common actions. */
  iconOf?: (id: string) => ZIcon | undefined
  /** Only for a menu that must decide before it opens; otherwise it opens by itself. */
  isOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

export function Menu({ trigger, items, onAction, lead: asked, iconOf, ...state }: MenuProps) {
  const icon = (item: MenuEntry) => item.icon ?? iconOf?.(item.id) ?? actionIcon(item.id)
  const rows = items.filter(isRow)
  const lead = asked ?? (rows.some(icon) && rows.every((row) => row.checked === undefined) ? "icon" : undefined)
  const row = (item: MenuEntry) => (
    <MenuItem key={item.id} id={item.id} textValue={item.label} isDisabled={item.disabled} className={cx(menuItemStyles({ tone: item.danger ? "danger" : "default" }))} data-checked={item.checked || undefined} aria-current={item.checked || undefined}>
      {lead === "icon" && <MenuLead icon={icon(item)} kindId={item.kindId} />}
      <span className="zr-menu-label min-w-0 flex-1 [overflow-wrap:anywhere]">
        {/* Named by its label alone; the hint is its description. */}
        {item.hint ? <><Text slot="label" className="block text-fg">{item.label}</Text><Text slot="description" className="block max-w-64 pb-0.5 text-small leading-small text-fg-muted">{item.hint}</Text></> : item.label}
      </span>
      {item.trailing !== undefined && <span className="zr-menu-trailing flex-none text-label leading-label text-fg-muted tabular-nums">{item.trailing}</span>}
      {item.shortcut && <kbd className="zr-context-keys text-label leading-label text-fg-dim [font-family:inherit]" aria-hidden>{item.shortcut}</kbd>}
      {item.checked && <Check size={16} aria-hidden className="zr-menu-check ml-auto flex-none text-fg-secondary" />}
    </MenuItem>
  )
  return (
    <MenuTrigger {...state}>
      {trigger}
      <PopoverOrSheet className={menuPopoverStyles} placement="bottom end" offset={4}>
        <AriaMenu className={menuStyles} onAction={(key) => onAction(String(key))}>
          {menuGroups(items).map((group, i) => (
            <Fragment key={group.rows[0]!.id}>
              {i > 0 && <Separator className="zr-context-sep mx-2.5 my-1.5 shrink-0 border-0 border-t border-solid border-border" />}
              {group.label === undefined ? group.rows.map(row) : (
                <MenuSection className="flex flex-col gap-0.5">
                  <Header className={menuSectionStyles}>{group.label}</Header>
                  {group.rows.map(row)}
                </MenuSection>
              )}
            </Fragment>
          ))}
        </AriaMenu>
      </PopoverOrSheet>
    </MenuTrigger>
  )
}
