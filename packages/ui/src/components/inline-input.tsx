import type { HTMLAttributes } from "react"

export interface InlineInputProps extends Omit<HTMLAttributes<HTMLInputElement>, "onChange" | "onBlur" | "onKeyDown" | "defaultValue"> {
  /** The text when editing starts; the field is uncontrolled and selected on focus. */
  value: string
  label: string
  maxLength?: number
  invalid?: boolean
  /** The text entered: Enter, or leaving the field with something typed. */
  onCommit: (text: string) => void
  /** Escape, or leaving the field empty. */
  onCancel: () => void
  /** Each edit, for an owner that sizes or validates as the person types. */
  onText?: (text: string) => void
}

/** A borderless text field that renames in place: focused and selected, Enter keeps, Escape drops. Its look is the caller's class. */
export function InlineInput({ value, label, maxLength, invalid, onCommit, onCancel, onText, ...rest }: InlineInputProps) {
  return (
    <input
      {...rest}
      // biome-ignore lint/a11y/noAutofocus: the field replaces a label the person just chose to rename, so it must take focus at once
      autoFocus
      spellCheck={false}
      defaultValue={value}
      maxLength={maxLength}
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      onFocus={(event) => event.target.select()}
      onChange={(event) => onText?.(event.target.value)}
      onBlur={(event) => (event.target.value.trim() === "" ? onCancel() : onCommit(event.target.value))}
      onKeyDown={(event) => {
        if (event.key === "Enter") onCommit(event.currentTarget.value)
        else if (event.key === "Escape") {
          event.stopPropagation()
          onCancel()
        }
      }}
    />
  )
}
