import { Button } from "./button.tsx"
import { Dialog, DialogActions, DialogForm } from "./dialog.tsx"
import { Field } from "./field.tsx"
import { useState } from "react"

export interface PromptDialogProps {
  title: string
  /** The field's label. */
  label: string
  /** The text it opens with. */
  initial?: string
  /** A sentence under the field when the last submit was refused (the dialog stays open). */
  error?: string
  /** The words of the two buttons: this package has no catalog. */
  confirm: string
  cancel: string
  isOpen: boolean
  onSubmit: (text: string) => void
  onCancel: () => void
}

/** One text field in a dialog (rename, name a version): Enter or the button submits the trimmed text. */
export function PromptDialog({ title, label, initial = "", error, confirm, cancel, isOpen, onSubmit, onCancel }: PromptDialogProps) {
  const [text, setText] = useState(initial)
  return (
    <Dialog title={title} isOpen={isOpen} onClose={onCancel} size="sm">
      <DialogForm
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit(text.trim())
        }}
      >
        <Field label={label} value={text} onChange={setText} autoFocus validationBehavior="aria" {...(error !== undefined && { error })} />
        <DialogActions>
          <Button variant="ghost" onPress={onCancel}>{cancel}</Button>
          <Button variant="primary" type="submit">{confirm}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
