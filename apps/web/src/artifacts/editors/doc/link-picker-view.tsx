// The "@" picker's popup: the suggestion menu with the pages and sections.
import type { SuggestionProps } from "@tiptap/suggestion"
import { MenuRow, MenuSection } from "@zorel/ui"
import { DocumentIcon, Hash } from "@zorel/icons"
import type { LinkTarget, PickerView } from "./link-picker"
import { m } from "./messages"
import { createPopupHost } from "./popup-host"
import { SuggestionMenu } from "./suggestion-menu"

const GROUPS = { page: "linkGroupPages", heading: "linkGroupHeadings" } as const

function Picker({ props, selected, onActive }: { props: SuggestionProps<LinkTarget>; selected: number; onActive: (index: number) => void }) {
  return (
    <SuggestionMenu
      props={props}
      label={m("linkPicker")}
      width={300}
      groupOf={(item) => item.kind}
      headingOf={(group) => m(GROUPS[group as keyof typeof GROUPS])}
      empty={<MenuSection>{m("linkPickerEmpty")}</MenuSection>}
      row={(item, at) => (
        <MenuRow key={item.key} role="option" label={item.text} {...(item.where && { description: item.where })} icon={item.kind === "page" ? DocumentIcon : Hash} active={at === selected} onHover={() => onActive(at)} rowRef={(el) => void (at === selected && el?.scrollIntoView?.({ block: "nearest" }))} onPress={() => props.command(item)} />
      )}
    />
  )
}

export const createPickerView = (onActive: (index: number) => void): PickerView => {
  const popup = createPopupHost()
  return { update: (props, selected) => popup.show(props ? <Picker props={props} selected={selected} onActive={onActive} /> : null) }
}
