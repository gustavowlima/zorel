import { type ReactNode, useEffect, useRef } from "react"
import type { ControlSize } from "./control-size"
import { FieldError, Input, Label, Text, TextArea, TextField, type TextFieldProps } from "react-aria-components"
import { cx } from "../cx"
import { fieldHintStyles, fieldLabelStyles, inputStyles, visuallyHidden } from "./looks"

export interface FieldProps extends TextFieldProps {
  label: string
  description?: string
  error?: string
  multiline?: boolean
  placeholder?: string
  size?: ControlSize
  /** The label names the field for screen readers only: the row or heading beside it already says what the field is. */
  hideLabel?: boolean
  /** Extra utilities for the box of the input itself. */
  inputClassName?: string
  /** An xs button inside the input, at its end (show the password). Leave it room with `inputClassName`. */
  action?: ReactNode
  /** Raise it each time a submit is refused for this field: the input shakes, once per change (transform only; still when motion is off). */
  shake?: number
}

const SHAKE = [0, -6, 5, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` }))

/** A refused field shakes like a "no". Skipped when the person asked for less motion, in the system or in Settings. */
function useShake(count: number | undefined) {
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  useEffect(() => {
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "off"
    if (count && !still) input.current?.animate?.(SHAKE, { duration: 320, easing: "ease-in-out" })
  }, [count])
  return input
}

export function Field({ label, description, error, multiline, placeholder, size = "md", hideLabel = false, className, inputClassName, action, shake, ...props }: FieldProps) {
  const input = useShake(shake)
  const box = cx(inputStyles({ size: multiline ? "md" : size, multiline: !!multiline }), inputClassName)
  const single = <Input ref={input} className={box} data-size={size} placeholder={placeholder} />
  return (
    <TextField {...props} className={cx("zr-field flex flex-col gap-1.5", typeof className === "string" && className)} isInvalid={props.isInvalid ?? error !== undefined}>
      <Label className={hideLabel ? cx(fieldLabelStyles, visuallyHidden) : fieldLabelStyles}>{label}</Label>
      {multiline ? <TextArea ref={input} className={cx(box, "zr-textarea")} data-size={size} placeholder={placeholder} /> : action ? (
        <div className="relative grid grid-cols-[minmax(0,1fr)]">
          {single}
          <div className="absolute inset-y-0 right-1.25 flex items-center">{action}</div>
        </div>
      ) : single}
      {description && <Text slot="description" className={fieldHintStyles}>{description}</Text>}
      {error && <FieldError className="zr-field-error text-small text-danger">{error}</FieldError>}
    </TextField>
  )
}
