// The floating note a screen shows after an action ("Task created", an undo): a menu-like card with its action beside it.
// The screen places it (`className`: absolute in a panel, or fixed on the window).
import { cx } from "@zorel/ui"
import type { ComponentProps } from "react"

export function Toast({ className, ...props }: ComponentProps<"div">) {
  return <div role="status" {...props} className={cx("z-50 flex items-center rounded-menu border border-border-floating bg-float shadow-float", className)} />
}
