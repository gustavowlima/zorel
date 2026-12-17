import { cx } from "../cx"
import { fieldHintStyles, fieldLabelStyles } from "./looks"
import { Select, type SelectProps } from "./select"

/** A Select with its label above and an optional hint under it, filling its column: what `Field` is to a text input, so the two line up in a row. */
export function SelectField({ description, className, ...props }: Omit<SelectProps, "variant" | "minWidth"> & { description?: string | undefined }) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <span className={fieldLabelStyles} aria-hidden>{props.label}</span>
      <Select {...props} className="[&>button]:w-full [&>button]:justify-between" />
      {description && <span className={fieldHintStyles}>{description}</span>}
    </div>
  )
}
