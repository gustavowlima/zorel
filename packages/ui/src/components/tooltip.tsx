import type { ReactNode } from "react"
import { Tooltip as AriaTooltip, TooltipTrigger } from "react-aria-components"

/** `children` must be a focusable element (a Button). The tip appears after 500 ms, on hover and on keyboard focus. */
export function Tooltip({ text, children, delay = 500, className, placement }: { text: ReactNode; children: ReactNode; delay?: number; className?: string; placement?: "top" | "bottom start" }) {
  return (
    <TooltipTrigger delay={delay} closeDelay={0}>
      {children}
      <AriaTooltip className={`zr-tooltip${className ? ` ${className}` : ""}`} placement={placement} offset={6}>{text}</AriaTooltip>
    </TooltipTrigger>
  )
}
