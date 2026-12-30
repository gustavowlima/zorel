import type { ZIcon } from "@zorel/icons"
import { SelectionIndicator, Tab, TabList, Tabs, ToggleButton, ToggleButtonGroup } from "react-aria-components"
import { cx } from "../cx"
import { segmentStyles, segmentThumbStyles, segmentTrayStyles, selectionLabelStyles, tabLineStyles, tabListStyles, tabStyles } from "./looks"

export interface SegmentedProps {
  label: string
  /** `count`: a quiet number after the label. */
  options: Array<{ id: string; label: string; count?: number; icon?: ZIcon }>
  /** null: none is raised. */
  value: string | null
  onChange: (id: string) => void
  /** "tabs": tab semantics (a view switcher) in place of a toggle group. */
  role?: "tabs"
  className?: string
}

/** Two to four exclusive choices side by side (RAC's ToggleButtonGroup: arrows move, one stays selected). */
export function Segmented({ label, options, value, onChange, role, className }: SegmentedProps) {
  const body = (option: SegmentedProps["options"][number]) => (
    <>
      <SelectionIndicator className={role === "tabs" ? tabLineStyles : segmentThumbStyles} />
      <span className={selectionLabelStyles}>
        {option.icon && <option.icon size={16} aria-hidden />}
        {option.label}
        {option.count !== undefined && <span className="mem-count text-small text-fg-dim tabular-nums">{option.count}</span>}
      </span>
    </>
  )
  if (role === "tabs") {
    return (
      <Tabs selectedKey={value ?? ""} onSelectionChange={(key) => onChange(String(key))}>
        <TabList aria-label={label} className={cx("zr-tab-list mem-seg self-auto", tabListStyles, className)}>
          {options.map((option) => (
            <Tab key={option.id} id={option.id} className={tabStyles}>{body(option)}</Tab>
          ))}
        </TabList>
      </Tabs>
    )
  }
  return (
    <ToggleButtonGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={value === null ? [] : [value]}
      onSelectionChange={(keys) => {
        const [next] = [...keys]
        if (next !== undefined && String(next) !== value) onChange(String(next))
      }}
      className={cx("zr-segmented", segmentTrayStyles, className)}
    >
      {options.map((option) => (
        <ToggleButton key={option.id} id={option.id} className={cx("zr-segment", segmentStyles)}>{body(option)}</ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
