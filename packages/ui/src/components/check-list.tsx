import type { ReactNode } from "react"
import { Checkbox, CheckboxGroup } from "react-aria-components"
import { cx } from "../cx"
import { CheckMark } from "./check-box"

export interface CheckListProps {
  label: string
  /** `lead` sits before the name (a face), `hint` after it (a role), as in a menu. */
  options: ReadonlyArray<{ id: string; name: string; lead?: ReactNode; hint?: string }>
  value: readonly string[]
  onChange: (next: string[]) => void
  className?: string
}

/** Things to tick (a checkbox group: Tab in, Space ticks): who or what at the left, its box at the right. The rows lie on the dialog itself, with no frame, and a ticked one stays lit. A long list scrolls. */
export function CheckList({ label, options, value, onChange, className }: CheckListProps) {
  return (
    <CheckboxGroup aria-label={label} value={[...value]} onChange={onChange} className={cx("zr-checklist -mx-2.5 flex max-h-65 flex-col gap-0.5 overflow-y-auto overscroll-contain", className)}>
      {options.map((o) => (
        <Checkbox key={o.id} value={o.id} className="zr-check group flex min-h-11 flex-none cursor-default items-center gap-3 rounded-control px-2.5 py-1.5 text-body leading-body text-fg outline-none transition-colors duration-(--dur-fast) data-[hovered]:bg-hover data-[focus-visible]:bg-hover data-[selected]:bg-select motion-reduce:transition-none">
          {o.lead}
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
            <span className="max-w-full flex-none truncate font-medium">{o.name}</span>
            {o.hint && <span className="min-w-0 text-small leading-(--leading-small) text-fg-muted">{o.hint}</span>}
          </span>
          <CheckMark />
        </Checkbox>
      ))}
    </CheckboxGroup>
  )
}
