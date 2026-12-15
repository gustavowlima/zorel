import { Check, Dot, type ZIcon } from "@zorel/icons"

import { cx } from "../cx.ts"

export interface MenuLeadProps {
  /** "icon": the row's icon (a neutral dot when it has none). "check": a check mark when selected, else blank: for value pickers. */
  lead?: "icon" | "check"
  icon?: ZIcon | undefined
  selected?: boolean | undefined
  /** An artifact kind: the icon takes its identity colour. */
  kindId?: string | undefined
  className?: string
}

/** The fixed-width first column of every menu row, so labels line up whatever the row shows. */
export function MenuLead({ lead = "icon", icon, selected, kindId, className }: MenuLeadProps) {
  const Icon = lead === "check" ? (selected ? Check : null) : (icon ?? Dot)
  return <span className={cx("zr-menu-lead inline-flex size-4 flex-none items-center justify-center text-fg-muted data-[kind]:text-(color:--kind)", className)} data-lead={lead} data-kind={kindId} aria-hidden>{Icon && <Icon size={16} />}</span>
}
