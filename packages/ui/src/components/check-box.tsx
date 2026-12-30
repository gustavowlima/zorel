import { Check } from "@zorel/icons"
import { Checkbox } from "react-aria-components"
import { cx } from "../cx"
import { checkBoxStyles } from "./looks"

/** The drawn box, inside a RAC Checkbox that is a `group`: the tick wipes in when it is selected. */
export const CheckMark = () => (
  <span className={cx(checkBoxStyles, "zr-check-box size-4.5 group-data-[selected]:border-primary group-data-[selected]:bg-primary")} aria-hidden>
    <Check size={12} className="transition-[clip-path] duration-(--dur) ease-out [clip-path:inset(0_100%_0_0)] group-data-[selected]:[clip-path:inset(0)] motion-reduce:transition-none" />
  </span>
)

export interface CheckBoxProps {
  /** Its accessible name: the text it ticks is drawn by the caller. */
  label: string
  isSelected: boolean
  onChange: (selected: boolean) => void
  isDisabled?: boolean
  className?: string
}

/** One box to tick, beside content of its own. A list of them is `CheckList`. */
export function CheckBox({ label, className, ...props }: CheckBoxProps) {
  return (
    <Checkbox {...props} aria-label={label} className={cx("group relative inline-flex flex-none cursor-default outline-none before:absolute before:-inset-2.5 data-[disabled]:opacity-50 data-[focus-visible]:[&>.zr-check-box]:border-border-field-hover", className)}>
      <CheckMark />
    </Checkbox>
  )
}
