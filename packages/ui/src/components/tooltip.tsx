import type { ReactNode } from "react"
import { Tooltip as AriaTooltip, TooltipTrigger } from "react-aria-components"

/** `children` must be a focusable element (a Button). The tip appears after 500 ms, on hover and on keyboard focus. */
export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <TooltipTrigger delay={500}>
      {children}
      <AriaTooltip className="zr-tooltip">{text}</AriaTooltip>
    </TooltipTrigger>
  )
}
