// The "@" picker's popup: the shared floating panel at the caret with the shared menu rows, grouped as pages and sections.
import type { SuggestionProps } from "@tiptap/suggestion"
import { FloatingPanel, MenuList, MenuRow, MenuSection } from "@zorel/ui"
import { DocumentIcon, Hash } from "@zorel/icons"
import { Fragment, type ReactNode } from "react"
import type { LinkTarget, PickerView } from "./link-picker"
import { m } from "./messages"
import { createPopupHost } from "./popup-host"

const GROUPS = { page: "linkGroupPages", heading: "linkGroupHeadings" } as const

function Picker({ props, selected, onActive }: { props: SuggestionProps<LinkTarget>; selected: number; onActive: (index: number) => void }) {
  const rect = props.clientRect?.()
  if (!rect) return null
  let group = ""
  return (
    <FloatingPanel anchor={rect} gap={4} style={{ width: 300, maxHeight: 320 }} onMouseDown={(event) => event.preventDefault()}>
      <MenuList label={m("linkPicker")} role="listbox">
        {props.items.length === 0 && <MenuSection>{m("linkPickerEmpty")}</MenuSection>}
        {props.items.map((item, at) => {
          let heading: ReactNode = null
          if (item.kind !== group) {
            group = item.kind
            heading = <MenuSection key={`g-${item.kind}`}>{m(GROUPS[item.kind])}</MenuSection>
          }
          return (
          <Fragment key={item.key}>
            {heading}
            <MenuRow role="option" label={item.text} {...(item.where && { description: item.where })} icon={item.kind === "page" ? DocumentIcon : Hash} active={at === selected} onHover={() => onActive(at)} rowRef={(el) => void (at === selected && el?.scrollIntoView?.({ block: "nearest" }))} onPress={() => props.command(item)} />
          </Fragment>
          )
        })}
      </MenuList>
    </FloatingPanel>
  )
}

export const createPickerView = (onActive: (index: number) => void): PickerView => {
  const popup = createPopupHost()
  return { update: (props, selected) => popup.show(props ? <Picker props={props} selected={selected} onActive={onActive} /> : null) }
}
