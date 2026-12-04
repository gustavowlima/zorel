import type { ReactNode } from "react"
import { SelectionIndicator, Tab, TabList, TabPanel, Tabs as AriaTabs } from "react-aria-components"

export interface TabsProps {
  tabs: Array<{ id: string; label: string; panel: ReactNode }>
  selected?: string
  onSelect?: (id: string) => void
  label: string
}

export function Tabs({ tabs, selected, onSelect, label }: TabsProps) {
  return (
    <AriaTabs selectedKey={selected} onSelectionChange={(key) => onSelect?.(String(key))} className="zr-tabs">
      <TabList aria-label={label} className="zr-tab-list">
        {tabs.map((tab) => <Tab key={tab.id} id={tab.id} className="zr-tab"><SelectionIndicator className="zr-sel" /><span className="zr-sel-label">{tab.label}</span></Tab>)}
      </TabList>
      {tabs.map((tab) => <TabPanel key={tab.id} id={tab.id} className="zr-tab-panel">{tab.panel}</TabPanel>)}
    </AriaTabs>
  )
}
