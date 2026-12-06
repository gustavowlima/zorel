import { SelectionIndicator, Tab, TabList, Tabs, ToggleButton, ToggleButtonGroup } from "react-aria-components"

export interface SegmentedProps {
  label: string
  /** `count`: a quiet number after the label. */
  options: Array<{ id: string; label: string; count?: number }>
  /** null: none is raised. */
  value: string | null
  onChange: (id: string) => void
  /** "tabs": tab semantics (a view switcher) in place of a toggle group. */
  role?: "tabs"
  /** With role "tabs": no tray around them, the picked one on a control fill (the page's own sections, as in Memory and Agents). */
}

/** Two to four exclusive choices side by side (RAC's ToggleButtonGroup: arrows move, one stays selected). */
export function Segmented({ label, options, value, onChange, role }: SegmentedProps) {
  const body = (option: SegmentedProps["options"][number]) => (
    <>
      <SelectionIndicator className="zr-sel" />
      <span className="zr-sel-label">
        {option.label}
        {option.count !== undefined && <span className="mem-count">{option.count}</span>}
      </span>
    </>
  )
  if (role === "tabs") {
    return (
      <Tabs selectedKey={value ?? ""} onSelectionChange={(key) => onChange(String(key))}>
        <TabList aria-label={label} className="zr-tab-list mem-seg">
          {options.map((option) => (
            <Tab key={option.id} id={option.id} className="zr-tab">{body(option)}</Tab>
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
      className="zr-segmented"
    >
      {options.map((option) => (
        <ToggleButton key={option.id} id={option.id} className="zr-segment">{body(option)}</ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
