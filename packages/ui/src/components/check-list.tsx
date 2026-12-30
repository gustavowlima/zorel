import { Check } from "@zorel/icons"
import type { ReactNode } from "react"
import { Checkbox, CheckboxGroup } from "react-aria-components"
import { cx } from "../cx"
import { checkBoxStyles, fieldHintStyles } from "./looks"

export interface CheckListProps {
  label: string
  /** `lead` sits before the name (a face), `hint` under it (a role). */
  options: ReadonlyArray<{ id: string; name: string; lead?: ReactNode; hint?: string }>
  value: readonly string[]
  onChange: (next: string[]) => void
  className?: string
}

/** A scrollable list of things to tick (a checkbox group: Tab in, Space ticks): who or what at the left, on the text's margin, its box at the right. */
export function CheckList({ label, options, value, onChange, className }: CheckListProps) {
  return (
    <CheckboxGroup aria-label={label} value={[...value]} onChange={onChange} className={cx("zr-checklist -mx-2 flex max-h-55 flex-col gap-0.5 overflow-y-auto", className)}>
      {options.map((o) => (
        <Checkbox key={o.id} value={o.id} className="zr-check group flex cursor-default items-center gap-3 rounded-item px-2 py-1.5 outline-none data-[hovered]:bg-hover data-[focus-visible]:bg-hover">
          {o.lead}
          <span className="flex min-w-0 flex-1 flex-col text-body leading-5 text-fg">
            {o.name}
            {o.hint && <span className={cx(fieldHintStyles, "truncate leading-4")}>{o.hint}</span>}
          </span>
          <span className={cx(checkBoxStyles, "zr-check-box size-4.5 group-data-[selected]:border-primary group-data-[selected]:bg-primary")} aria-hidden>
            <Check size={12} className="transition-[clip-path] duration-(--dur) ease-out [clip-path:inset(0_100%_0_0)] group-data-[selected]:[clip-path:inset(0)] motion-reduce:transition-none" />
          </span>
        </Checkbox>
      ))}
    </CheckboxGroup>
  )
}
