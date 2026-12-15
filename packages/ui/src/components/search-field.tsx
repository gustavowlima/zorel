import { Search } from "@zorel/icons"
import { type InputHTMLAttributes, type ReactNode, type Ref } from "react"
import type { ControlSize } from "./control-size.ts"
import { cva } from "class-variance-authority"
import { cx } from "../cx.ts"

export interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "onChange" | "value"> {
  label: string
  value: string
  onChange: (value: string) => void
  size?: ControlSize
  /** Stretch to the container instead of the toolbar width. */
  fill?: boolean
  /** What sits at the end: a shortcut hint or a clear button. */
  trailing?: ReactNode
  inputRef?: Ref<HTMLInputElement>
  className?: string
}

const searchStyles = cva(
  [
    "zr-search inline-flex cursor-text items-center gap-2 rounded-control border border-border bg-field pr-1.5 pl-4 text-fg-muted",
    "transition-[background-color,border-color] duration-(--dur-fast) ease-out",
    "hover:not-focus-within:border-border-strong hover:not-focus-within:bg-transparent focus-within:border-accent-line focus-within:bg-transparent"
  ],
  { variants: { size: { md: "h-(--field-h)", sm: "h-(--control-h-sm)" }, fill: { true: "w-full", false: "w-70" } }, defaultVariants: { size: "md", fill: false } }
)

/** The search box: the field look (fill, border, hover, accent when focused) around a bare input. Extra input props (role, aria-*) pass through. */
export function SearchField({ label, value, onChange, size = "md", fill = false, trailing, inputRef, className, ...input }: SearchFieldProps) {
  return (
    <label className={cx(searchStyles({ size, fill }), className)} data-size={size} data-fill={fill || undefined}>
      <Search size={16} aria-hidden />
      <input {...input} ref={inputRef} className="min-w-0 flex-1 border-0 bg-transparent text-body-sm text-fg outline-0 [font-family:inherit] placeholder:text-fg-muted [&::-webkit-search-cancel-button]:hidden" type="search" aria-label={label} placeholder={input.placeholder ?? label} value={value} onChange={(e) => onChange(e.target.value)} />
      {trailing}
    </label>
  )
}
