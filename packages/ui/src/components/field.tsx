import type { ControlSize } from "./control-size.ts"
import { FieldError, Input, Label, Text, TextArea, TextField, type TextFieldProps } from "react-aria-components"

export interface FieldProps extends TextFieldProps {
  label: string
  description?: string
  error?: string
  multiline?: boolean
  placeholder?: string
  size?: ControlSize
  /** The label names the field for screen readers only: the row or heading beside it already says what the field is. */
  hideLabel?: boolean
}

export function Field({ label, description, error, multiline, placeholder, size = "md", hideLabel = false, ...props }: FieldProps) {
  return (
    <TextField {...props} className="zr-field" isInvalid={props.isInvalid ?? error !== undefined}>
      <Label className={hideLabel ? "zr-field-label zr-visually-hidden" : "zr-field-label"}>{label}</Label>
      {multiline ? <TextArea className="zr-input zr-textarea" data-size={size} placeholder={placeholder} /> : <Input className="zr-input" data-size={size} placeholder={placeholder} />}
      {description && <Text slot="description" className="zr-field-hint">{description}</Text>}
      {error && <FieldError className="zr-field-error">{error}</FieldError>}
    </TextField>
  )
}
