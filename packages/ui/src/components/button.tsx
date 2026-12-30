import { Button as AriaButton, type ButtonProps as AriaButtonProps } from "react-aria-components"
import type { ZIcon } from "@zorel/icons"
import { cva, type VariantProps } from "class-variance-authority"
import type { Ref } from "react"
import { cx } from "../cx"
import { ChevronLeft } from "@zorel/icons"

/** The button's look, as classes: <Button> uses it, and so does a link that must look like one (`<Link className={buttonStyles({ variant: "ghost", size: "sm" })}>`).
 *  `zr-button` stays as the hook other styles and tests find a button by; the variant and size are on `data-variant` and `data-size`. */
export const buttonStyles = cva(
  [
    "zr-button inline-flex cursor-default items-center justify-center gap-2 rounded-control border-0 text-body font-medium leading-none select-none no-underline",
    "transition-[background-color,color,box-shadow,scale] duration-(--dur-fast) ease-out",
    "data-[pressed]:scale-[0.98] motion-reduce:scale-100",
    "data-[disabled]:opacity-50"
  ],
  {
    variants: {
      variant: {
        primary: "bg-primary text-on-primary shadow-solid data-[hovered]:bg-primary-hover data-[disabled]:opacity-45",
        secondary: "bg-control text-fg inset-ring-1 inset-ring-border data-[hovered]:bg-bg-control-hover aria-pressed:bg-accent-soft aria-pressed:text-accent-text",
        ghost: "bg-transparent text-fg-muted data-[hovered]:bg-hover data-[hovered]:text-fg aria-pressed:bg-accent-soft aria-pressed:text-accent-text",
        danger: "bg-danger-soft text-danger inset-ring-1 inset-ring-danger-soft data-[hovered]:bg-[color-mix(in_srgb,var(--color-danger)_22%,transparent)]",
        link: "h-auto bg-transparent p-0 text-small font-normal text-accent-text data-[hovered]:underline"
      },
      size: {
        xs: "h-(--control-h-xs) rounded-control-sm gap-1.5 px-2.5 text-small",
        sm: "h-(--control-h-sm) rounded-control-sm px-3 text-body-sm",
        md: "h-(--control-h) px-3.5",
        lg: "h-(--control-h-lg) px-5"
      }
    },
    defaultVariants: { variant: "secondary", size: "md" }
  }
)

export interface ButtonProps extends AriaButtonProps {
  ref?: Ref<HTMLButtonElement>
  /** `primary` is the one solid action of a place; `secondary` the default; `ghost` for a quiet action on its own, never in a row with filled ones. */
  variant?: "primary" | "secondary" | "ghost" | "danger" | "link"
  size?: "xs" | "sm" | "md" | "lg"
}

export function Button({ variant = "secondary", size = "md", className, ...props }: ButtonProps) {
  return <AriaButton {...props} data-variant={variant} data-size={size} className={cx(buttonStyles({ variant, size }), className ? String(className) : undefined)} />
}

export interface IconButtonProps extends Omit<ButtonProps, "children"> {
  icon: ZIcon
  /** Required: an icon alone has no name for a screen reader. */
  label: string
  /** The icon's size in px (16 for compact controls, 20 for standard controls, 24 for large controls). */
  iconSize?: number
}

const ICON_WIDTH = { xs: "w-(--control-h-xs)", sm: "w-(--control-h-sm)", md: "w-(--control-h)", lg: "w-(--control-h-lg)" }

/** Square, 30px by default (the "sm" control); `size="md"` is 36px, level with a md button beside it. */
export function IconButton({ icon: Icon, label, className, size = "sm", iconSize = size === "lg" ? 24 : size === "md" ? 20 : 16, ...props }: IconButtonProps) {
  return (
    <Button {...props} size={size} aria-label={label} variant={props.variant ?? "ghost"} className={cx("zr-icon-button", ICON_WIDTH[size], "shrink-0 p-0", className ? String(className) : undefined)}>
      <Icon size={iconSize} aria-hidden />
    </Button>
  )
}

/** The one way back (a page, a dialog step): a quiet chevron with the place it returns to as its name. */
export function BackButton({ label, onPress, size = "sm", isDisabled }: { label: string; onPress: () => void; size?: IconButtonProps["size"]; isDisabled?: boolean }) {
  return <IconButton icon={ChevronLeft} label={label} size={size} onPress={onPress} {...(isDisabled !== undefined && { isDisabled })} />
}
