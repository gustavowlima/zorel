// The "/" menu's popup: the shared floating panel at the caret with the shared menu rows, grouped, with the item's hint.
// It is drawn by its own React root on the body, because the suggestion plugin lives outside the editor's React tree.
import type { SuggestionProps } from "@tiptap/suggestion"
import { FloatingPanel, MenuList, MenuRow, MenuSection } from "@zorel/ui"
import { Fragment, type ReactNode } from "react"
import { m } from "./messages"
import { createPopupHost } from "./popup-host"
import type { SlashItem, SlashView, SlashViewFactory } from "./slash"

type Key = Parameters<typeof m>[0]

function Menu({ props, selected, onActive }: { props: SuggestionProps<SlashItem>; selected: number; onActive: (index: number) => void }) {
  const rect = props.clientRect?.()
  if (!rect) return null
  let group = ""
  // The shared menu pieces on the shared floating panel; the highlighted row is the active one.
  return (
    <FloatingPanel anchor={rect} gap={4} style={{ width: 280, maxHeight: 320 }} onMouseDown={(event) => event.preventDefault()}>
      <MenuList label={m("slashLabel")} role="listbox">
        {props.items.map((item, at) => {
          let heading: ReactNode = null
          if (item.group !== group) {
            group = item.group
            heading = <MenuSection key={`g-${item.group}`}>{m(`group.${item.group}` as Key)}</MenuSection>
          }
          return (
            <Fragment key={item.id}>
              {heading}
              <MenuRow role="option" label={m(item.title)} icon={item.icon} shortcut={item.shortcut} active={at === selected} onHover={() => onActive(at)} rowRef={(el) => void (at === selected && el?.scrollIntoView?.({ block: "nearest" }))} onPress={() => props.command(item)} />
            </Fragment>
          )
        })}
      </MenuList>
    </FloatingPanel>
  )
}

export const createSlashView: SlashViewFactory = (onActive) => {
  const popup = createPopupHost()
  return { update: (props, selected) => popup.show(props ? <Menu props={props} selected={selected} onActive={onActive} /> : null) }
}
