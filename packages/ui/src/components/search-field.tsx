import { Search } from "lucide-react"
import { type InputHTMLAttributes, type ReactNode, type Ref } from "react"
import type { ControlSize } from "./control-size.ts"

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

/** The search box: the field look (fill, border, hover, accent when focused) around a bare input. Extra input props (role, aria-*) pass through. */
export function SearchField({ label, value, onChange, size = "md", fill = false, trailing, inputRef, className = "", ...input }: SearchFieldProps) {
  return (
    <label className={`zr-search ${className}`.trim()} data-size={size} data-fill={fill || undefined}>
      <Search size={15} aria-hidden />
      <input {...input} ref={inputRef} type="search" aria-label={label} placeholder={input.placeholder ?? label} value={value} onChange={(e) => onChange(e.target.value)} />
      {trailing}
    </label>
  )
}
