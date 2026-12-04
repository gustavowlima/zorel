import { Button as AriaButton, type ButtonProps as AriaButtonProps } from "react-aria-components"
import type { LucideIcon } from "lucide-react"

export interface ButtonProps extends AriaButtonProps {
  /** `primary` is the one solid action of a place; `secondary` the default; `ghost` for quiet actions. */
  variant?: "primary" | "secondary" | "ghost" | "danger" | "link"
  size?: "xs" | "sm" | "md" | "lg"
}

export function Button({ variant = "secondary", size = "md", className, ...props }: ButtonProps) {
  return <AriaButton {...props} className={`zr-button zr-button-${variant} zr-size-${size}${className ? ` ${String(className)}` : ""}`} />
}

export interface IconButtonProps extends Omit<ButtonProps, "children"> {
  icon: LucideIcon
  /** Required: an icon alone has no name for a screen reader. */
  label: string
}

/** Square, 30px by default (the "sm" control); `size="md"` is 36px, level with a md button beside it. */
export function IconButton({ icon: Icon, label, className, size = "sm", ...props }: IconButtonProps) {
  return (
    <Button {...props} size={size} aria-label={label} variant={props.variant ?? "ghost"} className={`zr-icon-button${className ? ` ${String(className)}` : ""}`}>
      <Icon size={16} strokeWidth={1.6} aria-hidden />
    </Button>
  )
}
