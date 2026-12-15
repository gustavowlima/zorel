import type { ReactNode } from "react"
import { Checkbox, CheckboxGroup } from "react-aria-components"
import { cx } from "../cx.ts"
import { fieldHintStyles } from "./looks.ts"

export interface CheckListProps {
  label: string
  /** `lead` sits before the name (a face), `hint` after it (a role). */
  options: ReadonlyArray<{ id: string; name: string; lead?: ReactNode; hint?: string }>
  value: readonly string[]
  onChange: (next: string[]) => void
  className?: string
}

/** A scrollable list of things to tick (a checkbox group: Tab in, Space ticks). */
export function CheckList({ label, options, value, onChange, className }: CheckListProps) {
  return (
    <CheckboxGroup aria-label={label} value={[...value]} onChange={onChange} className={cx("zr-checklist flex max-h-55 flex-col gap-0.5 overflow-y-auto rounded-block border border-border bg-surface p-1", className)}>
      {options.map((o) => (
        <Checkbox key={o.id} value={o.id} className="zr-check group flex cursor-default items-center gap-3 rounded-item px-3 py-2 outline-none data-[hovered]:bg-hover">
          <span className="zr-check-box flex size-4 flex-none items-center justify-center rounded-tag border border-border-strong bg-field group-data-[selected]:border-accent group-data-[selected]:bg-accent group-data-[selected]:after:h-0.5 group-data-[selected]:after:w-2 group-data-[selected]:after:bg-on-accent group-data-[selected]:after:content-['']" aria-hidden />
          {o.lead}
          {o.name}
          {o.hint && <span className={fieldHintStyles}>{o.hint}</span>}
        </Checkbox>
      ))}
    </CheckboxGroup>
  )
}
