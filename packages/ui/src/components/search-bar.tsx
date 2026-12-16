import { Close } from "@zorel/icons"
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react"
import { cx } from "../cx.ts"
import { IconButton } from "./button.tsx"
import { SearchField, type SearchFieldProps } from "./search-field.tsx"

export interface SearchBarProps extends Omit<SearchFieldProps, "size" | "fill" | "inputRef" | "trailing"> {
  onClose: () => void
  closeLabel: string
  /** How many were found ("3 of 12"), said as it changes. */
  count?: string
  /** A control before the field (the editors' replace toggle). */
  leading?: ReactNode
  /** The controls between the field and Close (previous, next, match case). */
  tools?: ReactNode
  /** A second row (replace). */
  below?: ReactNode
}

/** The app's search: a floating card a search icon opens, with the field, what was found and Close. Takes the focus; Escape closes. The caller places it. */
export function SearchBar({ onClose, closeLabel, count, leading, tools, below, className, onKeyDown, ...field }: SearchBarProps) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => (input.current?.focus(), input.current?.select()), [])
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape") return onKeyDown?.(event)
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }
  return (
    <search className={cx("z-20 flex w-[min(--spacing(95),calc(100%_-_--spacing(8)))] flex-none animate-float-in flex-col gap-1 rounded-menu border border-border-strong bg-float p-1 shadow-float motion-reduce:animate-none", className)}>
      <div className="flex items-center gap-0.5">
        {leading}
        <SearchField
          {...field}
          inputRef={input}
          size="sm"
          fill
          className="min-w-0! flex-1! border-transparent! bg-transparent!"
          onKeyDown={onKey}
          trailing={count === undefined ? undefined : <span className="flex-none text-small whitespace-nowrap text-fg-muted tabular-nums" aria-live="polite">{count}</span>}
        />
        {tools}
        <IconButton icon={Close} label={closeLabel} onPress={onClose} />
      </div>
      {below}
    </search>
  )
}
