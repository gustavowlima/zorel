import type { ReactNode } from "react"
import { Checkbox, CheckboxGroup } from "react-aria-components"

export interface CheckListProps {
  label: string
  /** `lead` sits before the name (a face), `hint` after it (a role). */
  options: ReadonlyArray<{ id: string; name: string; lead?: ReactNode; hint?: string }>
  value: readonly string[]
  onChange: (next: string[]) => void
}

/** A scrollable list of things to tick (a checkbox group: Tab in, Space ticks). */
export function CheckList({ label, options, value, onChange }: CheckListProps) {
  return (
    <CheckboxGroup aria-label={label} value={[...value]} onChange={onChange} className="zr-checklist">
      {options.map((o) => (
        <Checkbox key={o.id} value={o.id} className="zr-check">
          <span className="zr-check-box" aria-hidden />
          {o.lead}
          {o.name}
          {o.hint && <span className="zr-field-hint">{o.hint}</span>}
        </Checkbox>
      ))}
    </CheckboxGroup>
  )
}
