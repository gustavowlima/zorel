import { FieldError, Input, Label, Text, TextArea, TextField, type TextFieldProps } from "react-aria-components"

export interface FieldProps extends TextFieldProps {
  label: string
  description?: string
  error?: string
  multiline?: boolean
  placeholder?: string
}

export function Field({ label, description, error, multiline, placeholder, ...props }: FieldProps) {
  return (
    <TextField {...props} className="zr-field" isInvalid={props.isInvalid ?? error !== undefined}>
      <Label className="zr-field-label">{label}</Label>
      {multiline ? <TextArea className="zr-input zr-textarea" placeholder={placeholder} /> : <Input className="zr-input" placeholder={placeholder} />}
      {description && <Text slot="description" className="zr-field-hint">{description}</Text>}
      {error && <FieldError className="zr-field-error">{error}</FieldError>}
    </TextField>
  )
}
