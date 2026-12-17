// The "/" menu's popup: the suggestion menu with the commands, each with its hint.
// It is drawn by its own React root on the body, because the suggestion plugin lives outside the editor's React tree.
import type { SuggestionProps } from "@tiptap/suggestion"
import { MenuRow } from "@zorel/ui"
import { m } from "./messages"
import { createPopupHost } from "./popup-host"
import type { SlashItem, SlashViewFactory } from "./slash"
import { SuggestionMenu } from "./suggestion-menu"

type Key = Parameters<typeof m>[0]

function Menu({ props, selected, onActive }: { props: SuggestionProps<SlashItem>; selected: number; onActive: (index: number) => void }) {
  return (
    <SuggestionMenu
      props={props}
      label={m("slashLabel")}
      width={280}
      groupOf={(item) => item.group}
      headingOf={(group) => m(`group.${group}` as Key)}
      row={(item, at) => (
        <MenuRow key={item.id} role="option" label={m(item.title)} icon={item.icon} shortcut={item.shortcut} active={at === selected} onHover={() => onActive(at)} rowRef={(el) => void (at === selected && el?.scrollIntoView?.({ block: "nearest" }))} onPress={() => props.command(item)} />
      )}
    />
  )
}

export const createSlashView: SlashViewFactory = (onActive) => {
  const popup = createPopupHost()
  return { update: (props, selected) => popup.show(props ? <Menu props={props} selected={selected} onActive={onActive} /> : null) }
}
