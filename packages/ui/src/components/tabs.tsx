import type { ReactNode } from "react"
import { SelectionIndicator, Tab, TabList, TabPanel, Tabs as AriaTabs } from "react-aria-components"
import { cx } from "../cx.ts"
import { segmentStyles, segmentTrayStyles, selectionIndicatorStyles, selectionLabelStyles } from "./looks.ts"

export interface TabsProps {
  tabs: Array<{ id: string; label: string; panel: ReactNode }>
  selected?: string
  onSelect?: (id: string) => void
  label: string
  className?: string
}

export function Tabs({ tabs, selected, onSelect, label, className }: TabsProps) {
  return (
    <AriaTabs selectedKey={selected} onSelectionChange={(key) => onSelect?.(String(key))} className={cx("zr-tabs flex flex-col gap-4", className)}>
      <TabList aria-label={label} className={cx("zr-tab-list self-start", segmentTrayStyles)}>
        {tabs.map((tab) => <Tab key={tab.id} id={tab.id} className={cx("zr-tab", segmentStyles({ pad: "tab" }))}><SelectionIndicator className={selectionIndicatorStyles} /><span className={selectionLabelStyles}>{tab.label}</span></Tab>)}
      </TabList>
      {tabs.map((tab) => <TabPanel key={tab.id} id={tab.id} className="zr-tab-panel outline-none">{tab.panel}</TabPanel>)}
    </AriaTabs>
  )
}
