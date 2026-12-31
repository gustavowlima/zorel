// A phone's navigation: the tabs at the bottom, on every place. A step inside one (a chat, an agent, a document) has the whole
// screen and a way back, as in the phone's own apps.
import { t } from "@zorel/i18n"
import { Agent, Bell, CommentIcon, House, ListCheck, More, Search, type ZIcon } from "@zorel/icons"
import { IconButton, cx } from "@zorel/ui"
import { createContext, useContext } from "react"
import { useLocation, useNavigate } from "react-router"
import { defineMessages } from "../state/messages"
import { BrandMark } from "./brand-mark"
import { paths } from "./navigation"
import { useShell } from "./store"
import { TopBarPortal, TopBarRow } from "./top-bar"

const m = defineMessages({ en: { more: "More" }, "pt-BR": { more: "Mais" } })
export const moreLabel = () => m("more")

const ITEMS: readonly { id: string; label: () => string; icon: ZIcon; path: string }[] = [
  { id: "nav-home", label: () => t("nav.homeScreen"), icon: House, path: "/" },
  { id: "nav-chats", label: () => t("nav.chats"), icon: CommentIcon, path: "/chats" },
  { id: "nav-tasks", label: () => t("nav.tasks"), icon: ListCheck, path: "/tasks" },
  { id: "nav-agents", label: () => t("nav.agents"), icon: Agent, path: "/agents" },
  { id: "more", label: moreLabel, icon: More, path: "/more" }
]
/** The places with a tab of their own. */
export const TABS: readonly string[] = ITEMS.map((i) => i.id)

/** A page inside a place: no tabs under it. */
export const insidePlace = (pathname: string) => /^\/(chat|desk|agents|projects|artifacts|routines|settings|memory\/pages)\/./.test(pathname)

export function PhoneTabs() {
  const { pending } = useShell()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  if (insidePlace(pathname)) return null
  const own = ITEMS.find((i) => i.path === pathname) ?? ITEMS.at(-1)
  return (
    // Hidden while the keyboard is up (phone-nav.tsx): the room is the text's.
    <nav aria-label={t("nav.label")} className="flex flex-none gap-0.5 bg-frame px-1 py-1.25 [:root[data-keyboard]_&]:hidden">
      {ITEMS.map((i) => (
        <button key={i.id} type="button" aria-current={i === own ? "page" : undefined} className={cx("relative flex h-14 min-w-0 flex-1 cursor-default flex-col items-center justify-center gap-1 rounded-item border-0 bg-transparent px-0.5 text-fg-muted outline-none [font-family:inherit] active:bg-hover", i === own && "bg-select text-fg")} onClick={() => navigate(i.path)}>
          <span className="relative">
            <i.icon size={20} aria-hidden />
            {i.id === "nav-home" && pending > 0 && <i className="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-warning ring-2 ring-frame" aria-hidden />}
          </span>
          <span className="max-w-full truncate text-label leading-label">{i.label()}</span>
        </button>
      ))}
    </nav>
  )
}

/** Opens the search (the command palette) from a phone's bar. */
export const PaletteOpener = createContext<() => void>(() => {})

/** Home's bar on a phone: the mark, the search and what waits for the person. The page has its own title. */
export function PhoneHomeBar() {
  const { pending } = useShell()
  const openPalette = useContext(PaletteOpener)
  const navigate = useNavigate()
  return (
    <TopBarPortal>
      <TopBarRow>
        <span role="img" aria-label={t("app.name")} className="flex-1 pl-1"><BrandMark className="size-7" /></span>
        <IconButton icon={Search} iconSize={20} label={t("nav.searchOrGo")} className="size-11 text-fg-muted" onPress={openPalette} />
        <span className="relative inline-flex">
          <IconButton icon={Bell} iconSize={20} label={pending > 0 ? `${t("nav.notifications")}, ${pending}` : t("nav.notifications")} className="size-11 text-fg-muted" onPress={() => navigate(paths.inbox)} />
          {pending > 0 && <i className="pointer-events-none absolute top-2.25 right-2.25 size-2 rounded-full bg-warning ring-2 ring-canvas" aria-hidden />}
        </span>
      </TopBarRow>
    </TopBarPortal>
  )
}
