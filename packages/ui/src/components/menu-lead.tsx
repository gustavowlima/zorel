import { Dot, type ZIcon } from "@zorel/icons"

import { cx } from "../cx"

export interface MenuLeadProps {
  icon?: ZIcon | undefined
  /** An artifact kind: the icon takes its identity colour. */
  kindId?: string | undefined
  className?: string
}

/** The fixed-width first column of an action menu, so labels line up whatever the row shows. */
export function MenuLead({ icon, kindId, className }: MenuLeadProps) {
  const Icon = icon ?? Dot
  return <span className={cx("zr-menu-lead inline-flex size-4 flex-none items-center justify-center text-fg-muted data-[kind]:text-(color:--kind)", className)} data-kind={kindId} aria-hidden><Icon size={16} /></span>
}
